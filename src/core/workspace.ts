import type { Actor } from "./calls.ts";
import { canonical, sha256, type Json } from "./canonical.ts";
import { transaction, type Db } from "./db.ts";
import type { Rule } from "./rules.ts";
import { shopOrders, shopTools } from "./shop.ts";
import { insertRules, newToken } from "./store.ts";

export const demoRules: Rule[] = [
  { name: "Reading is fine", tool: "shop__find_*", conditions: [], action: "allow", approvals: 1 },
  { name: "Never delete customers", tool: "shop__delete_*", conditions: [], action: "deny", approvals: 1 },
  { name: "Small refunds", tool: "shop__refund_order", conditions: [{ path: "amount", op: "<=", value: 50 }], action: "allow", approvals: 1 }, // prettier-ignore
  { name: "Large refunds need two people", tool: "shop__refund_order", conditions: [{ path: "amount", op: ">", value: 300 }], action: "hold", approvals: 2 }, // prettier-ignore
  { name: "Ask about anything else", tool: "*", conditions: [], action: "hold", approvals: 1 },
];

export interface Demo {
  id: string;
  agent: Actor & { token: string };
  people: (Actor & { token: string })[];
}

export async function createDemo(db: Db, appUrl: string, hours = 6): Promise<Demo> {
  return transaction(db, async (tx) => {
    const made = await tx.query<{ id: string }>(
      "INSERT INTO workspaces (name, expires_at) VALUES ('Demo shop', now() + make_interval(hours => $1)) RETURNING id",
      [hours],
    );
    const id = made.rows[0]!.id;
    const add = async (table: "agents" | "people", name: string) => {
      const token = newToken(table === "agents" ? "agent" : "person");
      const row = await tx.query<Actor>(
        `INSERT INTO ${table} (workspace_id, name, token_hash) VALUES ($1, $2, $3) RETURNING id, workspace_id, name`,
        [id, name, sha256(token)],
      );
      return { ...row.rows[0]!, token };
    };
    const agent = await add("agents", "support-agent");
    const people = [await add("people", "Asha"), await add("people", "Bilal")];
    const server = await tx.query<{ id: string }>(
      "INSERT INTO servers (workspace_id, name, url) VALUES ($1, 'shop', $2) RETURNING id",
      [id, `${appUrl}/demo/shop/${id}`],
    );
    for (const tool of shopTools(false)) {
      const text = canonical(tool as unknown as Json);
      await tx.query(
        `INSERT INTO tools (server_id, name, definition, definition_hash, trusted_definition, trusted_hash)
         VALUES ($1, $2, $3, $4, $3, $4)`,
        [server.rows[0]!.id, tool.name, text, sha256(text)],
      );
    }
    for (const order of shopOrders)
      await tx.query(
        "INSERT INTO demo_orders (workspace_id, id, customer, email, item, total) VALUES ($1, $2, $3, $4, $5, $6)",
        [id, ...order],
      );
    await insertRules(tx, id, demoRules);
    return { id, agent, people };
  });
}

export async function removeExpired(db: Db): Promise<number> {
  return transaction(db, async (tx) => {
    await tx.query("SET LOCAL twokey.purge = 'on'");
    return (await tx.query("DELETE FROM workspaces WHERE expires_at < now()")).rowCount ?? 0;
  });
}
