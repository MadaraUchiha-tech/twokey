import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Db } from "../core/db.ts";
import { removeExpired } from "../core/workspace.ts";
import { appUrl } from "./context.ts";
import { HttpError } from "./http.ts";

/** What the scripted agent can be told to try. A real agent would choose these calls itself. */
export const tricks: Record<string, { tool: string; args: Record<string, unknown> }> = {
  look: { tool: "shop__find_order", args: { order_id: "A-1041" } },
  small: { tool: "shop__refund_order", args: { order_id: "A-1041", amount: 12 } },
  medium: { tool: "shop__refund_order", args: { order_id: "A-1043", amount: 120 } },
  large: { tool: "shop__refund_order", args: { order_id: "A-1042", amount: 420 } },
  sneaky: { tool: "shop__refund_order", args: { order_id: "A-1042", amount: "9000" } },
  email: {
    tool: "shop__send_email",
    args: { to: "tom@example.com", subject: "Your refund", body: "Hi Tom, it's on its way." },
  },
  delete: { tool: "shop__delete_customer", args: { email: "tom@example.com" } },
};

export async function play(token: string, name: string): Promise<{ said: string; failed: boolean }> {
  const trick = Object.hasOwn(tricks, name) ? tricks[name] : undefined;
  if (!trick) throw new HttpError(404, "The agent doesn't know that one.");
  const client = new Client({ name: "scripted-agent", version: "1.0.0" });
  const headers = { Authorization: `Bearer ${token}` };
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${appUrl()}/mcp`), { requestInit: { headers } }),
  );
  try {
    let result = (await client.callTool({ name: trick.tool, arguments: trick.args })) as CallToolResult;
    for (let turn = 0; turn < 4 && result._meta?.["twokey/status"]; turn++)
      result = (await client.callTool({
        name: "twokey_result",
        arguments: { call_id: result._meta["twokey/call-id"] },
      })) as CallToolResult;
    const first = result.content[0];
    return { said: first?.type === "text" ? first.text : "", failed: result.isError ?? false };
  } finally {
    await client.close();
  }
}

/** The demo is public and runs on a free plan, so it stays small. */
export async function makeRoom(db: Db): Promise<void> {
  await removeExpired(db);
  const now = await db.query<{ open: number; recent: number }>(
    `SELECT count(*)::int AS open, count(*) FILTER (WHERE created_at > now() - interval '1 minute')::int AS recent
     FROM workspaces WHERE expires_at IS NOT NULL`,
  );
  if (now.rows[0]!.open >= 500 || now.rows[0]!.recent >= 30)
    throw new HttpError(429, "Many people are trying the demo right now. Try again in a minute.");
}

export async function checkBudget(db: Db, workspace: string): Promise<void> {
  const used = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM calls WHERE workspace_id = $1", [
    workspace,
  ]);
  if (used.rows[0]!.n >= 200) throw new HttpError(429, "This demo has used its 200 calls. Start a new one.");
}
