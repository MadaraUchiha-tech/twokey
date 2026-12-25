import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Call } from "../src/core/calls.ts";
import { connect } from "../src/core/db.ts";
import { handleMcp } from "../src/core/gateway.ts";
import { handleShop } from "../src/core/shop.ts";
import { createDemo, type Demo } from "../src/core/workspace.ts";
import { databaseUrl } from "./setup.ts";

export const db = connect(databaseUrl, 20);

/** What the pretend shop does when a call reaches it. */
export const shop = { afterCall: undefined as undefined | "hang up" | "stall", calls: 0 };

let http: Server;
export let url: string;

/** A real HTTP server with the gateway and the shop, so that tests go through the same doors as an agent. */
export async function open(): Promise<void> {
  http = createServer(async (incoming, outgoing) => {
    const body =
      incoming.method === "POST" ? Buffer.concat(await Array.fromAsync(incoming as Readable)) : null;
    const request = new Request(`${url}${incoming.url}`, {
      method: incoming.method!,
      headers: incoming.headers as Record<string, string>,
      body,
    });
    const shopId = /^\/demo\/shop\/(.+)$/.exec(incoming.url!)?.[1];
    const response = shopId
      ? await handleShop(db, shopId, request)
      : await handleMcp(db, request, { waitMs: 300 });
    if (shopId && body?.includes('"tools/call"')) {
      shop.calls++;
      if (shop.afterCall === "hang up") return void incoming.socket.destroy();
    }
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
}

export async function close(): Promise<void> {
  http.closeAllConnections();
  await new Promise((done) => http.close(done));
  await db.end();
}

export async function start(): Promise<Demo & { agentClient: Client }> {
  shop.afterCall = undefined;
  shop.calls = 0;
  const demo = await createDemo(db, url);
  const agentClient = new Client({ name: "test-agent", version: "1" });
  const headers = { Authorization: `Bearer ${demo.agent.token}` };
  await agentClient.connect(
    new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers } }),
  );
  return { ...demo, agentClient };
}

export async function ask(client: Client, name: string, args: Record<string, unknown>) {
  const result = (await client.callTool({ name, arguments: args })) as CallToolResult;
  const first = result.content[0];
  return { text: first?.type === "text" ? first.text : "", failed: result.isError ?? false };
}

export const callsOf = async (workspace: string) =>
  (await db.query<Call>("SELECT * FROM calls WHERE workspace_id = $1 ORDER BY created_at", [workspace])).rows;

export const order = async (workspace: string, id: string) =>
  (await db.query<{ refunded: number; refunds: number }>(
    "SELECT refunded::float, refunds FROM demo_orders WHERE workspace_id = $1 AND id = $2", [workspace, id])).rows[0]!; // prettier-ignore
