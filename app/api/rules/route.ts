import { z } from "zod";
import { ruleSchema } from "../../../src/core/rules.ts";
import { rulesHash, rulesOf, saveRules } from "../../../src/core/store.ts";
import { body, forPeople } from "../../../src/server/http.ts";

const change = z.object({ rules: z.array(ruleSchema).max(50), seen: z.string().max(100) });

export const GET = forPeople(async (_request, { db, person }) => {
  const rules = await rulesOf(db, person.workspace_id);
  return { rules, hash: rulesHash(rules) };
});

export const PUT = forPeople(async (request, { db, person }) => {
  const { rules, seen } = change.parse(await body(request));
  await saveRules(db, person, rules, seen);
  return { hash: rulesHash(rules) };
});
