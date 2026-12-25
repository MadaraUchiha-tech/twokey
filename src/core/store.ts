import { randomBytes } from "node:crypto";
import type { Tool as Definition } from "@modelcontextprotocol/sdk/types.js";
import { Refused, type Actor, type Tool } from "./calls.ts";
import { canonical, sha256, type Json } from "./canonical.ts";
import { transaction, type Db, type Tx } from "./db.ts";
import type { Server } from "./downstream.ts";
import { append } from "./log.ts";
import type { Rule } from "./rules.ts";

export interface StoredTool extends Tool {
  name: string;
  server_id: string;
  definition: string;
  trusted_definition: string | null;
}

export const newToken = (kind: "agent" | "person") => `tk_${kind}_${randomBytes(24).toString("base64url")}`;

/** Tokens are long and random, so a plain hash is enough: there is nothing to guess. */
export async function whoHas(db: Db, kind: "agents" | "people", token: string): Promise<Actor | undefined> {
  const found = await db.query<Actor>(
    `SELECT a.id, a.workspace_id, a.name FROM ${kind} a JOIN workspaces w ON w.id = a.workspace_id
     WHERE a.token_hash = $1 AND (w.expires_at IS NULL OR w.expires_at > now())`,
    [sha256(token)],
  );
  return found.rows[0];
}

export async function rulesOf(db: Db | Tx, workspace: string): Promise<Rule[]> {
  const found = await db.query<Rule>(
    "SELECT name, tool, conditions, action, approvals FROM rules WHERE workspace_id = $1 ORDER BY position",
    [workspace],
  );
  return found.rows;
}

export async function insertRules(tx: Tx, workspace: string, rules: Rule[]): Promise<void> {
  for (const [position, rule] of rules.entries())
    await tx.query(
      "INSERT INTO rules (workspace_id, position, name, tool, conditions, action, approvals) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [
        workspace,
        position,
        rule.name,
        rule.tool,
        JSON.stringify(rule.conditions),
        rule.action,
        rule.approvals,
      ],
    );
}

export const rulesHash = (rules: Rule[]) => sha256(canonical(rules));

/** `seenHash` belongs to the rules the person started from, so two editors can't undo each other's work. */
export async function saveRules(db: Db, person: Actor, rules: Rule[], seenHash: string): Promise<void> {
  await transaction(db, async (tx) => {
    await tx.query("SELECT 1 FROM workspaces WHERE id = $1 FOR NO KEY UPDATE", [person.workspace_id]);
    if (rulesHash(await rulesOf(tx, person.workspace_id)) !== seenHash)
      throw new Refused(
        "Someone else changed the rules while you were editing. Reload to see their version.",
      );
    await tx.query("DELETE FROM rules WHERE workspace_id = $1", [person.workspace_id]);
    await insertRules(tx, person.workspace_id, rules);
    await append(tx, person.workspace_id, {
      kind: "rules",
      actor: person.name,
      data: rules,
    });
  });
}

export async function serversOf(db: Db, workspace: string): Promise<Server[]> {
  return (await db.query<Server>("SELECT * FROM servers WHERE workspace_id = $1 ORDER BY name", [workspace]))
    .rows;
}

export async function toolsOf(db: Db, workspace: string): Promise<StoredTool[]> {
  const found = await db.query<StoredTool>(
    `SELECT t.*, s.name || '__' || t.name AS full_name FROM tools t JOIN servers s ON s.id = t.server_id
     WHERE s.workspace_id = $1 ORDER BY s.name, t.name`,
    [workspace],
  );
  return found.rows;
}

/** Remembers what a server offers now. What a person trusted stays as it was. */
export async function recordTools(db: Db, server: Server, definitions: Definition[]): Promise<void> {
  await transaction(db, async (tx) => {
    const known = await tx.query<{ name: string; definition_hash: string; trusted_hash: string | null }>(
      "SELECT name, definition_hash, trusted_hash FROM tools WHERE server_id = $1",
      [server.id],
    );
    const before = new Map(known.rows.map((row) => [row.name, row]));
    for (const definition of [...definitions].sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const text = canonical(definition as unknown as Json);
      const hash = sha256(text);
      const old = before.get(definition.name);
      if (old?.definition_hash === hash) continue;
      await tx.query(
        `INSERT INTO tools (server_id, name, definition, definition_hash) VALUES ($1, $2, $3, $4)
         ON CONFLICT (server_id, name) DO UPDATE SET definition = $3, definition_hash = $4`,
        [server.id, definition.name, text, hash],
      );
      if (old?.trusted_hash && old.trusted_hash !== hash)
        await append(tx, server.workspace_id, {
          kind: "tool changed",
          actor: server.name,
          data: { tool: `${server.name}__${definition.name}`, hash, trusted: old.trusted_hash },
        });
    }
  });
}

export async function trustTool(db: Db, person: Actor, toolId: string, seenHash: string): Promise<void> {
  await transaction(db, async (tx) => {
    const updated = await tx.query<{ name: string }>(
      `UPDATE tools t SET trusted_definition = definition, trusted_hash = definition_hash FROM servers s
       WHERE t.id = $1 AND s.id = t.server_id AND s.workspace_id = $2 AND t.definition_hash = $3
       RETURNING s.name || '__' || t.name AS name`,
      [toolId, person.workspace_id, seenHash],
    );
    if (!updated.rows[0]) throw new Refused("This tool changed again. Reload and check it once more.");
    const data = { tool: updated.rows[0].name, hash: seenHash };
    await append(tx, person.workspace_id, { kind: "trust", actor: person.name, data });
  });
}
