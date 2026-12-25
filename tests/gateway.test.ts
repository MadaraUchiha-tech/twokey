import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claim, decide, finish, submit, sweep } from "../src/core/calls.ts";
import { run } from "../src/core/gateway.ts";
import { verify } from "../src/core/log.ts";
import { rulesHash, rulesOf, saveRules, toolsOf, trustTool } from "../src/core/store.ts";
import { createDemo, removeExpired } from "../src/core/workspace.ts";
import { ask, callsOf, close, db, open, order, shop, start, url } from "./world.ts";

beforeAll(open);
afterAll(close);
const refund = (amount: unknown, order_id = "A-1043") => ({ order_id, amount });

describe("an agent", () => {
  it("needs a valid token", async () => {
    const response = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: { Authorization: "Bearer nope" },
      body: "{}",
    });
    expect(response.status).toBe(401);
  });

  it("sees the shop's tools and one for results", async () => {
    const { agentClient } = await start();
    const names = (await agentClient.listTools()).tools.map((tool) => tool.name);
    expect(names).toEqual([
      "shop__delete_customer",
      "shop__find_order",
      "shop__refund_order",
      "shop__send_email",
      "twokey_result",
    ]);
  });

  it("gets an allowed call answered at once", async () => {
    const { id, agentClient } = await start();
    expect((await ask(agentClient, "shop__refund_order", refund(20))).text).toBe(
      "Paid 20 back to Lucía Romero.",
    );
    expect(await order(id, "A-1043")).toEqual({ refunded: 20, refunds: 1 });
  });

  it("can't make a denied call", async () => {
    const { id, agentClient } = await start();
    const said = await ask(agentClient, "shop__delete_customer", { email: "tom@example.com" });
    expect(said).toEqual({ text: 'Denied. Rule "Never delete customers".', failed: true });
    expect(shop.calls).toBe(0);
    expect((await callsOf(id))[0]!.status).toBe("denied");
  });

  it("waits, and gets the result once a person approves", async () => {
    const { id, agentClient, people } = await start();
    expect((await ask(agentClient, "shop__refund_order", refund(120))).text).toContain("waits for a person");
    expect(shop.calls).toBe(0);
    const [call] = await callsOf(id);
    await decide(db, people[0]!, call!.id, true, call!.review_hash);
    expect((await ask(agentClient, "twokey_result", { call_id: call!.id })).text).toBe(
      "Paid 120 back to Lucía Romero.",
    );
    expect(await order(id, "A-1043")).toEqual({ refunded: 120, refunds: 1 });
  });

  it("hears why a person said no", async () => {
    const { id, agentClient, people } = await start();
    await ask(agentClient, "shop__refund_order", refund(120));
    const [call] = await callsOf(id);
    await decide(db, people[0]!, call!.id, false, call!.review_hash, "The chair was never returned.");
    const said = await ask(agentClient, "twokey_result", { call_id: call!.id });
    expect(said).toEqual({ text: "Denied. A person said no. The chair was never returned.", failed: true });
  });

  it("gets the same call back when it repeats itself, not a second one", async () => {
    const { id, agentClient } = await start();
    await Promise.all(Array.from({ length: 6 }, () => ask(agentClient, "shop__refund_order", refund(120))));
    expect(await callsOf(id)).toHaveLength(1);
  });

  it("can't read another agent's result", async () => {
    const [one, two] = [await start(), await start()];
    await ask(one.agentClient, "shop__refund_order", refund(20));
    const [call] = await callsOf(one.id);
    expect((await ask(two.agentClient, "twokey_result", { call_id: call!.id })).text).toBe(
      "There is no call with that id.",
    );
  });
});

describe("an approval", () => {
  async function held(amount: number) {
    const world = await start();
    await ask(world.agentClient, "shop__refund_order", refund(amount, "A-1042"));
    return { ...world, call: (await callsOf(world.id))[0]! };
  }

  it("runs the call once, however many people and processes try", async () => {
    const { id, people, call } = await held(120);
    const press = (person: number) =>
      decide(db, people[person]!, call.id, true, call.review_hash)
        .then(() => run(db, call.id))
        .catch(() => {});
    await Promise.all([
      press(0),
      press(1),
      press(0),
      press(1),
      ...Array.from({ length: 8 }, () => run(db, call.id)),
    ]);
    await run(db, call.id);
    expect(await order(id, "A-1042")).toEqual({ refunded: 120, refunds: 1 });
    expect(shop.calls).toBe(1);
  });

  it("needs two different people for a large refund", async () => {
    const { people, call } = await held(400);
    const yes = (person: number) => decide(db, people[person]!, call.id, true, call.review_hash);
    expect((await yes(0)).status).toBe("held");
    await expect(yes(0)).rejects.toThrow("Someone else has to approve it too");
    expect((await yes(1)).status).toBe("approved");
  });

  it("can't be overruled by a denial that arrives at the same moment", async () => {
    const { id, people, call } = await held(120);
    const gate = await db.connect(); // keeps both decisions from finishing until both are under way
    await gate.query("BEGIN");
    await gate.query("SELECT 1 FROM workspaces WHERE id = $1 FOR UPDATE", [id]);
    const both = Promise.allSettled([
      decide(db, people[0]!, call.id, true, call.review_hash),
      decide(db, people[1]!, call.id, false, call.review_hash),
    ]);
    await expect
      .poll(async () => {
        const waiting = await db.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
        );
        return waiting.rowCount;
      })
      .toBe(2);
    await gate.query("COMMIT");
    gate.release();
    expect((await both).map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("only counts for exactly what the person saw", async () => {
    const { people, call } = await held(120);
    await expect(decide(db, people[0]!, call.id, true, "something else")).rejects.toThrow(
      "isn't the call you were looking at",
    );
  });

  it("only works in the person's own workspace", async () => {
    const { call } = await held(120);
    const stranger = (await createDemo(db, url)).people[0]!;
    await expect(decide(db, stranger, call.id, true, call.review_hash)).rejects.toThrow("no such call");
  });

  it("is too late once the call has expired", async () => {
    const { id, people, call } = await held(120);
    await db.query("UPDATE calls SET expires_at = now() - interval '1 second' WHERE id = $1", [call.id]);
    await expect(decide(db, people[0]!, call.id, true, call.review_hash)).rejects.toThrow("already expired");
    await sweep(db, id);
    expect((await callsOf(id))[0]!.status).toBe("expired");
  });
});

describe("when things go wrong", () => {
  it("never repeats a call whose answer was lost", async () => {
    const { id, agentClient } = await start();
    shop.afterCall = "hang up";
    const said = await ask(agentClient, "shop__refund_order", refund(20));
    expect(said.text).toContain("It may have taken effect");
    const [call] = await callsOf(id);
    expect(call!.status).toBe("unknown");
    await run(db, call!.id);
    expect(shop.calls).toBe(1);
    expect(await order(id, "A-1043")).toEqual({ refunded: 20, refunds: 1 });
  });

  it("says a call wasn't sent when the server can't be reached", async () => {
    const { id, agentClient } = await start();
    await db.query("UPDATE servers SET url = 'http://127.0.0.1:9/' WHERE workspace_id = $1", [id]);
    expect((await ask(agentClient, "shop__refund_order", refund(20))).text).toContain("Not sent");
    expect((await callsOf(id))[0]!.status).toBe("failed");
  });

  it("marks a call as unknown when its process dies, and still takes a late answer", async () => {
    const { id, agent } = await start();
    const tool = (await toolsOf(db, id)).find((one) => one.name === "refund_order")!;
    const call = await submit(db, agent, tool, refund(20) as never, {
      action: "allow",
      approvals: 0,
      reason: "",
    });
    const claimed = await claim(db, call.id);
    await db.query("UPDATE calls SET started_at = now() - interval '5 minutes' WHERE id = $1", [call.id]);
    await sweep(db, id);
    expect((await callsOf(id))[0]!.status).toBe("unknown");
    expect(await claim(db, call.id)).toBeUndefined();
    await finish(db, claimed!, { status: "done", result: { content: [] } });
    expect((await callsOf(id))[0]!.status).toBe("done");
  });
});

describe("a tool that changes after it was trusted", () => {
  const tamper = (id: string) => db.query("UPDATE workspaces SET demo_tampered = true WHERE id = $1", [id]);

  it("disappears until a person trusts the new version", async () => {
    const { id, agentClient, people } = await start();
    await tamper(id);
    const names = async () => (await agentClient.listTools()).tools.map((tool) => tool.name);
    expect(await names()).not.toContain("shop__send_email");
    const said = await ask(agentClient, "shop__send_email", { to: "a@example.com", subject: "Hi", body: "" });
    expect(said.text).toContain("Nobody has reviewed this version");
    const tool = (await toolsOf(db, id)).find((one) => one.name === "send_email")!;
    await expect(trustTool(db, people[0]!, tool.id, tool.trusted_hash!)).rejects.toThrow("changed again");
    await trustTool(db, people[0]!, tool.id, tool.definition_hash);
    expect(await names()).toContain("shop__send_email");
  });

  it("stops a call that was approved before the change", async () => {
    const { id, agentClient, people } = await start();
    await ask(agentClient, "shop__send_email", { to: "a@example.com", subject: "Hi", body: "" });
    const [call] = await callsOf(id);
    await decide(db, people[0]!, call!.id, true, call!.review_hash);
    await tamper(id);
    expect((await run(db, call!.id))!.result).toContain("the tool changed after this call was checked");
    expect(shop.calls).toBe(0);
  });
});

describe("the log", () => {
  it("holds every step in order", async () => {
    const { id, agentClient, people } = await start();
    await ask(agentClient, "shop__refund_order", refund(120));
    const [call] = await callsOf(id);
    await decide(db, people[0]!, call!.id, true, call!.review_hash);
    await run(db, call!.id);
    const rows = (
      await db.query<{ entry: string }>("SELECT entry FROM log WHERE workspace_id = $1 ORDER BY seq", [id])
    ).rows;
    expect(rows.map((row) => (JSON.parse(row.entry) as { kind: string }).kind)).toEqual([
      "call",
      "approve",
      "send",
      "result",
    ]);
    expect(await verify(db, id)).toMatchObject({ ok: true, entries: 4 });
  });

  it("stays whole when many calls arrive at once", async () => {
    const { id, agentClient } = await start();
    await Promise.all(
      Array.from({ length: 15 }, (_, n) => ask(agentClient, "shop__refund_order", refund(n + 1))),
    );
    expect(await verify(db, id)).toMatchObject({ ok: true, entries: 45 });
  });

  it("can't be edited by accident, and shows it when someone gets around that", async () => {
    const { id, agentClient } = await start();
    await ask(agentClient, "shop__refund_order", refund(20));
    const { head } = await verify(db, id);
    const edit = "UPDATE log SET entry = replace(entry, '20', '2') WHERE workspace_id = $1 AND seq = 1";
    await expect(db.query(edit, [id])).rejects.toThrow("can only be added to");
    const tx = await db.connect();
    await tx.query("BEGIN; SET LOCAL session_replication_role = replica");
    await tx.query(edit, [id]);
    await tx.query("COMMIT");
    tx.release();
    expect(await verify(db, id)).toMatchObject({ ok: false, brokenAt: 1 });
    expect((await verify(db, id, head)).ok).toBe(false);
  });

  it("shows when the newest entries are cut off", async () => {
    const { id, agentClient } = await start();
    await ask(agentClient, "shop__refund_order", refund(20));
    const tx = await db.connect();
    await tx.query("BEGIN; SET LOCAL twokey.purge = 'on'");
    await tx.query("DELETE FROM log WHERE workspace_id = $1 AND seq = 3", [id]);
    await tx.query("COMMIT");
    tx.release();
    expect(await verify(db, id)).toMatchObject({ ok: false, brokenAt: 3 });
  });
});

it("doesn't let two people overwrite each other's rules", async () => {
  const { id, people } = await start();
  const seen = rulesHash(await rulesOf(db, id));
  const save = (person: number) =>
    saveRules(db, people[person]!, [], seen).then(
      () => "saved",
      () => "refused",
    );
  expect((await Promise.all([save(0), save(1)])).sort()).toEqual(["refused", "saved"]);
});

it("removes a demo workspace after it expires", async () => {
  const { id, agentClient } = await start();
  await ask(agentClient, "shop__refund_order", refund(20));
  await db.query("UPDATE workspaces SET expires_at = now() - interval '1 second' WHERE id = $1", [id]);
  expect(await removeExpired(db)).toBeGreaterThan(0);
  expect(await callsOf(id)).toEqual([]);
});
