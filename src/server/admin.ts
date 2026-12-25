import { parseArgs } from "node:util";
import { sha256 } from "../core/canonical.ts";
import { connect, transaction } from "../core/db.ts";
import { listTools, withClient, type Server } from "../core/downstream.ts";
import { insertRules, newToken, recordTools } from "../core/store.ts";

const usage = `npm run admin -- init                          create your workspace
npm run admin -- person <name>                 let a person approve calls, and print their token
npm run admin -- agent <name>                  let an agent make calls, and print its token
npm run admin -- server <name> <url> [--token-env NAME]
                                               put an MCP server behind Twokey. If it needs a token,
                                               say which environment variable holds it`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { "token-env": { type: "string" } },
});
const [command, name, url] = positionals;
const db = connect(process.env.DATABASE_URL ?? "", 1);

async function workspace(): Promise<string> {
  const found = await db.query<{ id: string }>("SELECT id FROM workspaces WHERE expires_at IS NULL LIMIT 1");
  if (!found.rows[0]) throw new Error("Run init first.");
  return found.rows[0].id;
}

async function add(table: "people" | "agents"): Promise<void> {
  const token = newToken(table === "people" ? "person" : "agent");
  await db.query(`INSERT INTO ${table} (workspace_id, name, token_hash) VALUES ($1, $2, $3)`, [
    await workspace(),
    name,
    sha256(token),
  ]);
  console.log(`${name}'s token. Twokey only keeps a hash, so save it now:\n\n${token}`);
}

try {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL first.");
  if (command === "init") {
    if (await workspace().catch(() => undefined)) throw new Error("You already have a workspace.");
    await transaction(db, async (tx) => {
      const made = await tx.query<{ id: string }>(
        "INSERT INTO workspaces (name) VALUES ('Main') RETURNING id",
      );
      await insertRules(tx, made.rows[0]!.id, [
        { name: "Ask about everything", tool: "*", conditions: [], action: "hold", approvals: 1 },
      ]);
    });
    console.log("Done. Every call now waits for a person until you add rules that allow some.");
  } else if (command === "person" && name) {
    await add("people");
  } else if (command === "agent" && name) {
    await add("agents");
  } else if (command === "server" && name && url) {
    const added = await db.query<Server>(
      "INSERT INTO servers (workspace_id, name, url, token_env) VALUES ($1, $2, $3, $4) RETURNING *",
      [await workspace(), name, new URL(url).href, values["token-env"] ?? null],
    );
    const tools = await withClient(added.rows[0]!, listTools);
    await recordTools(db, added.rows[0]!, tools);
    console.log(
      `Found ${tools.length} tools. Agents can use them once someone trusts them on the Tools page.`,
    );
  } else {
    console.log(usage);
    process.exitCode = 2;
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await db.end();
}
