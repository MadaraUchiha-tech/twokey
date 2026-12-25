import { Server as McpServer } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool as Definition,
} from "@modelcontextprotocol/sdk/types.js";
import { claim, finish, reviewHash, submit, sweep, type Actor, type Call, type Outcome } from "./calls.ts";
import { canonical, sha256, type Json } from "./canonical.ts";
import type { Db } from "./db.ts";
import { callTool, listTools, problem, withClient, type Server } from "./downstream.ts";
import { evaluate } from "./rules.ts";
import { recordTools, rulesOf, serversOf, toolsOf, whoHas } from "./store.ts";

const RESULT_TOOL: Definition = {
  name: "twokey_result",
  description:
    "Get the result of an earlier call that was waiting for a person's approval. Waits a short while if it is still open.",
  inputSchema: {
    type: "object",
    properties: { call_id: { type: "string", description: "The id you were given" } },
    required: ["call_id"],
  },
  annotations: { readOnlyHint: true },
};

export interface Options {
  /** How long an agent's request stays open while a person decides. */
  waitMs?: number;
}

export async function handleMcp(
  db: Db,
  request: Request,
  { waitMs = 20_000 }: Options = {},
): Promise<Response> {
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const agent = token && (await whoHas(db, "agents", token));
  if (!agent)
    return Response.json(
      { error: "Send a valid agent token." },
      { status: 401, headers: { "WWW-Authenticate": "Bearer" } },
    );

  const server = new McpServer({ name: "twokey", version: "0.1.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: await offered(db, agent.workspace_id),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const args = (params.arguments ?? {}) as Json;
    if (params.name === RESULT_TOOL.name) {
      const id = (args as { call_id?: Json }).call_id;
      return answer(db, typeof id === "string" ? await settle(db, agent, id, waitMs) : undefined);
    }
    const call = await receive(db, agent, params.name, args);
    return typeof call === "string"
      ? (problem(call) as CallToolResult)
      : answer(db, await settle(db, agent, call.id, waitMs));
  });
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
    maxRequestBodySize: 100_000,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}

/** Agents only see tools whose current definition is the one a person trusted. */
async function offered(db: Db, workspace: string): Promise<Definition[]> {
  const refresh = (server: Server) =>
    withClient(server, async (client) => recordTools(db, server, await listTools(client)));
  await Promise.all((await serversOf(db, workspace)).map((server) => refresh(server).catch(() => {})));
  const trusted = (await toolsOf(db, workspace)).filter((tool) => tool.trusted_hash === tool.definition_hash);
  return [
    ...trusted.map((tool) => ({ ...(JSON.parse(tool.definition) as Definition), name: tool.full_name })),
    RESULT_TOOL,
  ];
}

async function receive(db: Db, agent: Actor, name: string, args: Json): Promise<Call | string> {
  const tool = (await toolsOf(db, agent.workspace_id)).find((one) => one.full_name === name);
  if (!tool) return `There is no tool called ${name}.`;
  const verdict =
    tool.trusted_hash === tool.definition_hash
      ? evaluate(await rulesOf(db, agent.workspace_id), name, args)
      : { action: "deny" as const, approvals: 0, reason: "Nobody has reviewed this version of the tool yet" };
  return submit(db, agent, tool, args, verdict);
}

/** Runs an approved call. Safe to use from many places at once, because `claim` lets only one through. */
export async function run(db: Db, callId: string): Promise<Call | undefined> {
  const call = await claim(db, callId);
  return call && finish(db, call, await send(db, call));
}

async function send(db: Db, call: Call): Promise<Outcome> {
  const found = await db.query<Server & { tool: string }>(
    "SELECT s.*, t.name AS tool FROM tools t JOIN servers s ON s.id = t.server_id WHERE t.id = $1",
    [call.tool_id],
  );
  const { tool, ...server } = found.rows[0]!;
  let sending = false;
  try {
    return await withClient(server, async (client) => {
      const definitions = await listTools(client);
      const now = definitions.find((one) => one.name === tool);
      const hash = now && sha256(canonical(now as unknown as Json));
      if (!hash || reviewHash(call.tool_name, hash, call.args) !== call.review_hash) {
        await recordTools(db, server, definitions);
        return {
          status: "failed",
          result: problem("Not sent: the tool changed after this call was checked."),
        };
      }
      sending = true;
      return callTool(client, tool, JSON.parse(call.args) as Json, call.id);
    });
  } catch (error) {
    if (sending)
      return { status: "unknown", result: problem("The connection failed while the call was being sent.") };
    return {
      status: "failed",
      result: problem(`Not sent: couldn't reach ${server.name}. ${(error as Error).message}`),
    };
  }
}

async function settle(db: Db, agent: Actor, id: string, waitMs: number): Promise<Call | undefined> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const until = Date.now() + waitMs;
  for (;;) {
    await sweep(db, agent.workspace_id);
    const found = await db.query<Call>("SELECT * FROM calls WHERE id = $1 AND agent_id = $2", [id, agent.id]);
    const call = found.rows[0];
    if (call?.status === "approved") {
      const ran = await run(db, id);
      if (ran) return ran;
    } else if (!call || !["held", "running"].includes(call.status) || Date.now() >= until) {
      return call;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

async function answer(db: Db, call: Call | undefined): Promise<CallToolResult> {
  if (!call) return problem("There is no call with that id.") as CallToolResult;
  switch (call.status) {
    case "done":
    case "failed":
      return JSON.parse(call.result!) as CallToolResult;
    case "denied": {
      const note = await db.query<{ note: string }>(
        "SELECT note FROM decisions WHERE call_id = $1 AND NOT approve",
        [call.id],
      );
      const why = note.rows[0] ? `A person said no. ${note.rows[0].note}` : `${call.reason}.`;
      return problem(`Denied. ${why}`.trim()) as CallToolResult;
    }
    case "expired":
      return problem("Nobody decided in time, so the call was not sent.") as CallToolResult;
    case "unknown":
      return problem(
        "The call was sent, but no answer came back. It may have taken effect. Check before you try it again.",
      ) as CallToolResult;
    default: {
      const waiting = call.status === "held" ? "waits for a person's approval" : "is still running";
      const text = `This call ${waiting}. Don't send it again. Use twokey_result with call_id ${call.id} to get the result.`;
      return {
        content: [{ type: "text", text }],
        _meta: { "twokey/call-id": call.id, "twokey/status": call.status },
      };
    }
  }
}
