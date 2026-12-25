import type { Json } from "./canonical.ts";
import { evaluate, type Rule, type Verdict } from "./rules.ts";

export interface Past {
  id: string;
  tool_name: string;
  args: string;
}

export interface Change {
  id: string;
  tool: string;
  args: string;
  before: Verdict;
  after: Verdict;
}

/** What would a new set of rules have done with the calls that agents really made? */
export function replay(before: Rule[], after: Rule[], calls: Past[]): Change[] {
  const changes: Change[] = [];
  for (const call of calls) {
    const args = JSON.parse(call.args) as Json;
    const [was, is] = [evaluate(before, call.tool_name, args), evaluate(after, call.tool_name, args)];
    const same = was.action === is.action && (is.action !== "hold" || was.approvals === is.approvals);
    if (!same) changes.push({ id: call.id, tool: call.tool_name, args: call.args, before: was, after: is });
  }
  return changes;
}
