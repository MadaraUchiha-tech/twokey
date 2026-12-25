import { describe, expect, test as it } from "vitest";
import { canonical } from "../src/core/canonical.ts";
import { evaluate, glob, ruleSchema, test, type Condition, type Rule } from "../src/core/rules.ts";

const rule = (action: Rule["action"], conditions: Condition[] = [], more: Partial<Rule> = {}): Rule =>
  ruleSchema.parse({ name: `${action} it`, tool: "shop__refund", conditions, action, ...more });
const amount = (op: Condition["op"], value: number): Condition => ({ path: "amount", op, value });

describe("glob", () => {
  it.each([
    ["shop__*", "shop__refund", true],
    ["*__delete_*", "crm__delete_customer", true],
    ["shop__*", "bank__refund", false],
    ["*", "", true],
    ["a*b*c", "a-b-b-c", true],
    ["a*b*c", "a-c-b", false],
    ["shop.refund", "shop_refund", false],
    ["", "x", false],
  ])("%s on %s", (pattern, text, expected) => expect(glob(pattern, text)).toBe(expected));

  it("stays fast on hostile text", () => {
    const start = performance.now();
    expect(glob("*a*a*a*a*a*a*a*b", "a".repeat(20_000))).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("conditions", () => {
  it.each<[Condition, unknown, boolean | undefined]>([
    [amount("<=", 50), { amount: 50 }, true],
    [amount("<=", 50), { amount: 50.01 }, false],
    [amount("<=", 50), { amount: "50" }, undefined],
    [amount("<=", 50), {}, undefined],
    [{ path: "to.country", op: "in", value: ["IN", "DE"] }, { to: { country: "DE" } }, true],
    [{ path: "to.country", op: "in", value: ["IN", "DE"] }, { to: { country: 5 } }, undefined],
    [{ path: "plan", op: "!=", value: "free" }, { plan: null }, undefined],
    [{ path: "to", op: "matches", value: "*@example.com" }, { to: "a@example.com" }, true],
    [{ path: "constructor.name", op: "=", value: "Object" }, {}, undefined],
  ])("%j on %j", (condition, args, expected) => expect(test(condition, args as never)).toBe(expected));
});

describe("evaluate", () => {
  it("holds a call when no rule matches", () => {
    expect(evaluate([], "shop__refund", {})).toMatchObject({ action: "hold", approvals: 1 });
  });

  it("lets the first matching rule decide", () => {
    const rules = [rule("allow", [amount("<=", 50)]), rule("hold", [amount("<=", 500)]), rule("deny")];
    const actions = [20, 200, 2000].map((n) => evaluate(rules, "shop__refund", { amount: n }).action);
    expect(actions).toEqual(["allow", "hold", "deny"]);
  });

  it("doesn't let a number sent as text slip past a deny rule", () => {
    const rules = [rule("deny", [amount(">", 500)]), rule("allow")];
    expect(evaluate(rules, "shop__refund", { amount: 900 }).action).toBe("deny");
    expect(evaluate(rules, "shop__refund", { amount: 20 }).action).toBe("allow");
    expect(evaluate(rules, "shop__refund", { amount: "900" }).action).toBe("hold");
    expect(evaluate(rules, "shop__refund", {}).action).toBe("hold");
  });

  it("still denies when a later rule is certain", () => {
    const rules = [rule("hold", [amount(">", 500)]), rule("deny")];
    expect(evaluate(rules, "shop__refund", {}).action).toBe("deny");
  });

  it("asks for the larger number of approvals when in doubt", () => {
    const rules = [rule("hold", [amount(">", 500)], { approvals: 2 }), rule("hold")];
    expect(evaluate(rules, "shop__refund", {}).approvals).toBe(2);
  });
});

it("writes the same data as the same text", () => {
  expect(canonical({ b: [1, { d: null, c: "é" }], a: 1.5 })).toBe(
    canonical({ a: 1.5, b: [1, { c: "é", d: null }] }),
  );
  expect(canonical({ a: "1" })).not.toBe(canonical({ a: 1 }));
});
