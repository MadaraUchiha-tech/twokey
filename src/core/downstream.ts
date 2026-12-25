import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema, ErrorCode, McpError, type Tool } from "@modelcontextprotocol/sdk/types.js";
import type { Outcome } from "./calls.ts";
import type { Json } from "./canonical.ts";

export interface Server {
  id: string;
  workspace_id: string;
  name: string;
  url: string;
  token_env: string | null;
}

export const TIMEOUT_MS = 30_000;

export const problem = (text: string): Json => ({ content: [{ type: "text", text }], isError: true });

export async function withClient<T>(server: Server, work: (client: Client) => Promise<T>): Promise<T> {
  const token = server.token_env ? process.env[server.token_env] : undefined;
  if (server.token_env && !token) throw new Error(`${server.token_env} isn't set`);
  const transport = new StreamableHTTPClientTransport(new URL(server.url), {
    requestInit: token ? { headers: { Authorization: `Bearer ${token}` } } : {},
  });
  const client = new Client({ name: "twokey", version: "0.1.0" });
  try {
    await client.connect(transport, { timeout: TIMEOUT_MS });
    return await work(client);
  } finally {
    await client.close().catch(() => {});
  }
}

export async function listTools(client: Client): Promise<Tool[]> {
  const tools: Tool[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : {}, { timeout: TIMEOUT_MS });
    tools.push(...page.tools);
    cursor = page.nextCursor;
  } while (cursor && tools.length < 1000);
  return tools;
}

/** Sends a call once. It is never repeated here, because a refund that was sent twice is paid twice. */
export async function callTool(client: Client, name: string, args: Json, callId: string): Promise<Outcome> {
  try {
    const result = await client.request(
      {
        method: "tools/call",
        params: { name, arguments: args as Record<string, Json>, _meta: { "twokey/call-id": callId } },
      },
      CallToolResultSchema,
      { timeout: TIMEOUT_MS },
    );
    return { status: result.isError ? "failed" : "done", result: result as Json };
  } catch (error) {
    if (wasRefused(error)) return { status: "failed", result: problem((error as Error).message) };
    return {
      status: "unknown",
      result: problem("The call was sent, but no answer came back. It may have taken effect."),
    };
  }
}

/** True only if the server itself said no. A timeout or a lost connection says nothing about what it did. */
function wasRefused(error: unknown): boolean {
  const silent: number[] = [ErrorCode.RequestTimeout, ErrorCode.ConnectionClosed];
  if (error instanceof McpError) return !silent.includes(error.code);
  return (
    error instanceof StreamableHTTPError && error.code !== undefined && error.code >= 400 && error.code < 500
  );
}
