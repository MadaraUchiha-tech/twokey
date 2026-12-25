// Lets doublebook (https://github.com/MadaraUchiha-tech/doublebook) try the orders in which two requests can
// reach the database, and fails if any order ends in a way that no one-at-a-time order could.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { submit, type Actor } from "../src/core/calls.ts";
import type { Json } from "../src/core/canonical.ts";
import { connect } from "../src/core/db.ts";
import { evaluate } from "../src/core/rules.ts";
import { rulesHash, rulesOf, toolsOf } from "../src/core/store.ts";
import { createDemo, demoRules } from "../src/core/workspace.ts";
import { migrate } from "../src/server/migrate.ts";

const admin = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/postgres";
const url = Object.assign(new URL(admin), { pathname: "/twokey_races" });
const port = 3290;

const setup = connect(admin, 1);
await setup.query("DROP DATABASE IF EXISTS twokey_races WITH (FORCE)");
await setup.query("CREATE DATABASE twokey_races");
await setup.end();
const db = connect(url.href, 4);
await migrate(db);
const demo = await createDemo(db, `http://127.0.0.1:${port}`);
const [asha, bilal] = demo.people as [Actor & { token: string }, Actor & { token: string }];

async function hold(amount: number, order_id: string) {
  const tool = (await toolsOf(db, demo.id)).find((one) => one.name === "refund_order")!;
  const args: Json = { amount, order_id };
  return submit(db, demo.agent, tool, args, evaluate(demoRules, tool.full_name, args));
}
const one = await hold(120, "A-1043");
const seen = rulesHash(await rulesOf(db, demo.id));
await db.end();

const cookie = (token: string) => `twokey=${Buffer.from(JSON.stringify({ token })).toString("base64url")}`;
const say = (person: { token: string }, call: { id: string; review_hash: string }, approve: boolean) => ({
  method: "POST",
  path: `/api/calls/${call.id}`,
  headers: { cookie: cookie(person.token) },
  json: { approve, seen: call.review_hash },
});
const save = (person: { token: string }, rules: object[]) => ({
  method: "PUT",
  path: "/api/rules",
  headers: { cookie: cookie(person.token) },
  json: { rules, seen },
});
const ask = {
  method: "POST",
  path: "/mcp",
  headers: { authorization: `Bearer ${demo.agent.token}`, accept: "application/json, text/event-stream" },
  json: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "shop__refund_order", arguments: { amount: 90, order_id: "A-1043" } } }, // prettier-ignore
};

const scenarios: Record<string, [object, object]> = {
  "Two people approve the same refund": [say(asha, one, true), say(bilal, one, true)],
  "One person approves while the other denies": [say(asha, one, true), say(bilal, one, false)],
  "The agent repeats a call that has to wait": [ask, ask],
  "Two people save different rules": [save(asha, []), save(bilal, demoRules.slice(0, 1))],
};

/** JSON objects become TOML inline tables. */
const toml = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(toml).join(", ")}]`
    : value !== null && typeof value === "object"
      ? `{ ${Object.entries(value)
          .map(([key, one]) => `${JSON.stringify(key)} = ${toml(one)}`)
          .join(", ")} }`
      : JSON.stringify(value);

const folder = mkdtempSync(join(tmpdir(), "twokey-races-"));
let worst = 0;
const only = process.argv[2];
for (const [name, requests] of Object.entries(scenarios)) {
  if (only && !name.includes(only)) continue;
  const lines = [
    `name = ${JSON.stringify(name)}`,
    "[database]",
    `url = ${JSON.stringify(url.href)}`,
    "[app]",
    `command = "npx next start --port ${port}"`,
    `directory = ${JSON.stringify(process.cwd())}`,
    `url = "http://127.0.0.1:${port}"`,
    `env = ${toml({ DATABASE_URL: `postgresql://${url.username}:${url.password}@127.0.0.1:{port}/twokey_races`, DEMO: "1", WAIT_SECONDS: "0", APP_URL: `http://127.0.0.1:${port}` })}`,
    ...requests.flatMap((request, n) => [
      "[[request]]",
      `name = "${n ? "second" : "first"}"`,
      ...Object.entries(request).map(([key, value]) => `${key} = ${toml(value)}`),
    ]),
  ];
  const file = join(folder, "scenario.toml");
  writeFileSync(file, lines.join("\n"));
  console.log(`\n${name}`);
  const ran = spawnSync(process.env.DOUBLEBOOK ?? "doublebook", [file, ...process.argv.slice(3)], {
    stdio: "inherit",
  });
  worst = Math.max(worst, ran.status ?? 2);
}
process.exitCode = worst;
