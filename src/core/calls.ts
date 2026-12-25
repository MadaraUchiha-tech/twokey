import { canonical, sha256, type Json } from "./canonical.ts";
import { transaction, type Db, type Tx } from "./db.ts";
import { append } from "./log.ts";
import type { Verdict } from "./rules.ts";

export type Status = "held" | "approved" | "running" | "done" | "failed" | "unknown" | "denied" | "expired";

export interface Call {
  id: string;
  workspace_id: string;
  agent_id: string;
  tool_id: string;
  tool_name: string;
  args: string;
  review_hash: string;
  reason: string;
  held: boolean;
  approvals_needed: number;
  status: Status;
  result: string | null;
  created_at: Date;
  expires_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
}

export interface Actor {
  id: string;
  workspace_id: string;
  name: string;
}

export interface Tool {
  id: string;
  /** What the agent calls it: `server__tool`. */
  full_name: string;
  definition_hash: string;
  trusted_hash: string | null;
}

/** What happened to a call that was sent. "unknown" means it may or may not have taken effect. */
export interface Outcome {
  status: "done" | "failed" | "unknown";
  result: Json;
}

export class Refused extends Error {}

export const HOLD_MINUTES = 30;
/** Longer than the gateway waits for a tool, so a call this old has lost the process that was running it. */
export const LOST_AFTER_SECONDS = 90;

export function reviewHash(tool: string, definitionHash: string, args: string): string {
  return sha256(canonical([tool, definitionHash, args]));
}

/** Records a call and what the rules say about it. */
export async function submit(db: Db, agent: Actor, tool: Tool, args: Json, verdict: Verdict): Promise<Call> {
  const text = canonical(args);
  const hash = reviewHash(tool.full_name, tool.definition_hash, text);
  const status: Status = { allow: "approved", hold: "held", deny: "denied" }[verdict.action] as Status;
  for (let attempt = 0; attempt < 5; attempt++) {
    const call = await transaction(db, async (tx) => {
      const added = await tx.query<Call>(
        `INSERT INTO calls (workspace_id, agent_id, tool_id, tool_name, args, review_hash, reason, held,
                            approvals_needed, status, expires_at, finished_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now() + make_interval(mins => $11),
                 CASE WHEN $10 = 'denied' THEN now() END)
         ON CONFLICT (agent_id, review_hash) WHERE held AND status IN ('held', 'approved', 'running') DO NOTHING
         RETURNING *`,
        [agent.workspace_id, agent.id, tool.id, tool.full_name, text, hash, verdict.reason, status === "held",
         status === "held" ? verdict.approvals : 0, status, HOLD_MINUTES], // prettier-ignore
      );
      if (added.rows[0]) {
        const data = { tool: tool.full_name, args: text, status, reason: verdict.reason, hash };
        await append(tx, agent.workspace_id, {
          kind: "call",
          actor: agent.name,
          call: added.rows[0].id,
          data,
        });
        return added.rows[0];
      }
      const open = await tx.query<Call>(
        `SELECT * FROM calls WHERE agent_id = $1 AND review_hash = $2 AND held
         AND status IN ('held', 'approved', 'running')`,
        [agent.id, hash],
      );
      return open.rows[0]; // empty if it finished in between: then this one is new after all
    });
    if (call) return call;
  }
  throw new Error("couldn't record the call");
}

/** `seenHash` is the hash of what was on the person's screen, so nobody approves something they didn't see. */
export async function decide(
  db: Db,
  person: Actor,
  callId: string,
  approve: boolean,
  seenHash: string,
  note = "",
): Promise<Call> {
  return transaction(db, async (tx) => {
    const found = await tx.query<Call & { late: boolean }>(
      "SELECT *, expires_at < now() AS late FROM calls WHERE id = $1 AND workspace_id = $2 FOR UPDATE",
      [callId, person.workspace_id],
    );
    const call = found.rows[0];
    if (!call) throw new Refused("There is no such call.");
    if (call.status !== "held" || call.late)
      throw new Refused(`This call is already ${call.late ? "expired" : call.status}.`);
    if (call.review_hash !== seenHash)
      throw new Refused("This isn't the call you were looking at. Reload and check it again.");
    const added = await tx.query(
      "INSERT INTO decisions (call_id, person_id, approve, note) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
      [callId, person.id, approve, note],
    );
    if (!added.rowCount)
      throw new Refused("You have already decided on this call. Someone else has to approve it too.");
    await append(tx, person.workspace_id, {
      kind: approve ? "approve" : "deny",
      actor: person.name,
      call: callId,
      data: { hash: call.review_hash, note },
    });
    const count = await tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM decisions WHERE call_id = $1 AND approve",
      [callId],
    );
    const status: Status = !approve
      ? "denied"
      : count.rows[0]!.n >= call.approvals_needed
        ? "approved"
        : "held";
    const updated = await tx.query<Call>(
      "UPDATE calls SET status = $2, finished_at = CASE WHEN $2 = 'denied' THEN now() END WHERE id = $1 RETURNING *",
      [callId, status],
    );
    return updated.rows[0]!;
  });
}

/** Only one caller ever gets the call back. That caller, and nobody else, may send it. */
export async function claim(db: Db, callId: string): Promise<Call | undefined> {
  return transaction(db, async (tx) => {
    const claimed = await tx.query<Call>(
      "UPDATE calls SET status = 'running', started_at = now() WHERE id = $1 AND status = 'approved' RETURNING *",
      [callId],
    );
    const call = claimed.rows[0];
    if (call) await append(tx, call.workspace_id, { kind: "send", actor: "twokey", call: callId });
    return call;
  });
}

export async function finish(db: Db, call: Call, outcome: Outcome): Promise<Call> {
  return transaction(db, async (tx) => {
    const result = canonical(outcome.result);
    const updated = await tx.query<Call>(
      // A slow answer may still arrive after the call was given up on. The truth is better than "unknown".
      `UPDATE calls SET status = $2, result = $3, finished_at = now()
       WHERE id = $1 AND status IN ('running', 'unknown') RETURNING *`,
      [call.id, outcome.status, result],
    );
    if (!updated.rows[0]) throw new Error(`call ${call.id} isn't running`);
    const data = { status: outcome.status, result: sha256(result) };
    await append(tx, call.workspace_id, { kind: "result", actor: "twokey", call: call.id, data });
    return updated.rows[0];
  });
}

/** Closes calls nobody decided on in time, and calls whose process died while they were running. */
export async function sweep(db: Db, workspace: string): Promise<void> {
  const late = `(status = 'held' AND expires_at < now())
    OR (status = 'running' AND started_at < now() - make_interval(secs => ${LOST_AFTER_SECONDS}))`;
  const any = await db.query(`SELECT 1 FROM calls WHERE workspace_id = $1 AND (${late}) LIMIT 1`, [
    workspace,
  ]);
  if (!any.rowCount) return;
  await transaction(db, async (tx: Tx) => {
    const closed = await tx.query<Call>(
      `UPDATE calls SET status = CASE status WHEN 'held' THEN 'expired' ELSE 'unknown' END, finished_at = now()
       WHERE id IN (SELECT id FROM calls WHERE workspace_id = $1 AND (${late}) ORDER BY id FOR UPDATE SKIP LOCKED)
       RETURNING *`,
      [workspace],
    );
    for (const call of closed.rows)
      await append(tx, workspace, { kind: call.status, actor: "twokey", call: call.id });
  });
}
