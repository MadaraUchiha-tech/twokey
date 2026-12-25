import { expect, it } from "vitest";
import { replay } from "../src/core/replay.ts";
import { demoRules } from "../src/core/workspace.ts";

const refund = (id: string, amount: number) => ({
  id,
  tool_name: "shop__refund_order",
  args: `{"amount":${amount}}`,
});

it("shows only the past calls that a rule change would treat differently", () => {
  const stricter = structuredClone(demoRules);
  stricter[2]!.conditions[0]!.value = 25;
  const changes = replay(demoRules, stricter, [refund("a", 20), refund("b", 40), refund("c", 400)]);
  expect(changes.map((change) => [change.id, change.before.action, change.after.action])).toEqual([
    ["b", "allow", "hold"],
  ]);
});
