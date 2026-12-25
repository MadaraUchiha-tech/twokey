import { canonical, sha256, type Json } from "./canonical.ts";
import type { Db, Tx } from "./db.ts";

export interface Entry {
  kind: string;
  actor: string;
  call?: string;
  data?: Json;
}

/**
 * Adds an entry that includes the hash of the one before it, so changing an old entry breaks every later hash.
 * It runs in the transaction that makes the change it describes: neither can be saved without the other.
 */
export async function append(tx: Tx, workspace: string, entry: Entry): Promise<void> {
  const head = await tx.query<{ log_seq: string; log_hash: string }>(
    "SELECT log_seq, log_hash FROM workspaces WHERE id = $1 FOR NO KEY UPDATE",
    [workspace],
  );
  const { log_seq, log_hash } = head.rows[0]!;
  const seq = Number(log_seq) + 1;
  const text = canonical({ ...entry, seq, at: new Date().toISOString() });
  const hash = sha256(log_hash + text);
  await tx.query("INSERT INTO log (workspace_id, seq, entry, hash) VALUES ($1, $2, $3, $4)", [
    workspace,
    seq,
    text,
    hash,
  ]);
  await tx.query("UPDATE workspaces SET log_seq = $2, log_hash = $3 WHERE id = $1", [workspace, seq, hash]);
}

export interface Check {
  ok: boolean;
  entries: number;
  head: string;
  /** The first entry that doesn't fit. */
  brokenAt?: number;
}

/** Pass a head hash you saved elsewhere to also catch a log that was rewritten from start to end. */
export async function verify(db: Db, workspace: string, savedHead?: string): Promise<Check> {
  const { rows } = await db.query<{
    seq: string;
    entry: string;
    hash: string;
    log_seq: string;
    log_hash: string;
  }>(
    `SELECT l.seq, l.entry, l.hash, w.log_seq, w.log_hash FROM workspaces w
     LEFT JOIN log l ON l.workspace_id = w.id WHERE w.id = $1 ORDER BY l.seq`,
    [workspace],
  );
  let previous = "";
  let seen = !savedHead;
  const entries = rows.filter((row) => row.seq !== null);
  for (const [index, row] of entries.entries()) {
    const seq = index + 1;
    const fits = Number(row.seq) === seq && row.hash === sha256(previous + row.entry);
    if (!fits) return { ok: false, entries: entries.length, head: previous, brokenAt: seq };
    previous = row.hash;
    seen ||= previous === savedHead;
  }
  const complete =
    rows.length > 0 && Number(rows[0]!.log_seq) === entries.length && rows[0]!.log_hash === previous;
  if (!complete) return { ok: false, entries: entries.length, head: previous, brokenAt: entries.length + 1 };
  return { ok: seen, entries: entries.length, head: previous };
}
