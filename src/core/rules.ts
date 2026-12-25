import { z } from "zod";
import { canonical, type Json } from "./canonical.ts";

export const conditionSchema = z.object({
  path: z.string().min(1).max(200),
  op: z.enum(["<", "<=", ">", ">=", "=", "!=", "in", "matches"]),
  value: z.json(),
});

export const ruleSchema = z.object({
  name: z.string().trim().min(1).max(120),
  tool: z.string().trim().min(1).max(200),
  conditions: z.array(conditionSchema).max(10),
  action: z.enum(["allow", "hold", "deny"]),
  approvals: z.number().int().min(1).max(5).default(1),
});

export type Condition = z.infer<typeof conditionSchema>;
export type Rule = z.infer<typeof ruleSchema>;
export type Action = Rule["action"];
export interface Verdict {
  action: Action;
  approvals: number;
  reason: string;
}

/** `*` stands for any text. Takes linear-ish time, so a rule can't be used to stall the gateway. */
export function glob(pattern: string, text: string): boolean {
  let p = 0;
  let t = 0;
  let star = -1;
  let from = 0;
  while (t < text.length) {
    if (pattern[p] === "*") {
      star = p++;
      from = t;
    } else if (p < pattern.length && pattern[p] === text[t]) {
      p++;
      t++;
    } else if (star >= 0) {
      p = star + 1;
      t = ++from;
    } else {
      return false;
    }
  }
  while (pattern[p] === "*") p++;
  return p === pattern.length;
}

function lookUp(args: Json, path: string): Json | undefined {
  let value: Json | undefined = args;
  for (const key of path.split(".")) {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) return undefined;
    value = (value as { [key: string]: Json })[key];
  }
  return value;
}

/** Undefined means "can't tell": the value is missing or isn't the kind the rule expects. */
export function test(condition: Condition, args: Json): boolean | undefined {
  const actual = lookUp(args, condition.path);
  const wanted = condition.value;
  if (actual === undefined) return undefined;
  const sameKind = (other: Json) => typeof other === typeof actual && (other === null) === (actual === null);
  switch (condition.op) {
    case "=":
      return sameKind(wanted) ? canonical(actual) === canonical(wanted) : undefined;
    case "!=":
      return sameKind(wanted) ? canonical(actual) !== canonical(wanted) : undefined;
    case "in":
      if (!Array.isArray(wanted) || !wanted.some(sameKind)) return undefined;
      return wanted.some((one) => canonical(one) === canonical(actual));
    case "matches":
      return typeof actual === "string" && typeof wanted === "string" ? glob(wanted, actual) : undefined;
  }
  if (typeof actual !== "number" || typeof wanted !== "number") return undefined;
  switch (condition.op) {
    case "<":
      return actual < wanted;
    case "<=":
      return actual <= wanted;
    case ">":
      return actual > wanted;
    case ">=":
      return actual >= wanted;
  }
}

/**
 * The first rule that matches decides. Without one, a person does.
 *
 * A rule that can't be checked never lets a call through: an "allow" rule is skipped, and after a "hold" or
 * "deny" rule that might have applied, the best the call can get is a person's approval. Otherwise an agent
 * could get past "deny refunds over 500" by sending "900" as text.
 */
export function evaluate(rules: Rule[], tool: string, args: Json): Verdict {
  let doubt: Verdict | undefined;
  for (const rule of rules) {
    if (!glob(rule.tool, tool)) continue;
    const results = rule.conditions.map((condition) => test(condition, args));
    if (results.includes(false)) continue;
    const unclear = results.indexOf(undefined);
    if (unclear >= 0) {
      if (rule.action !== "allow")
        doubt ??= {
          action: "hold",
          approvals: rule.approvals,
          reason: `"${rule.name}" might apply, but ${rule.conditions[unclear]!.path} is missing or has an unexpected type`,
        };
      continue;
    }
    if (rule.action === "deny" || !doubt)
      return { action: rule.action, approvals: rule.approvals, reason: `Rule "${rule.name}"` };
    return { ...doubt, approvals: Math.max(doubt.approvals, rule.approvals) };
  }
  return doubt ?? { action: "hold", approvals: 1, reason: "No rule matches" };
}
