import { z } from "zod";
import { replay, type Past } from "../../../../src/core/replay.ts";
import { ruleSchema } from "../../../../src/core/rules.ts";
import { rulesOf } from "../../../../src/core/store.ts";
import { body, forPeople } from "../../../../src/server/http.ts";

export const POST = forPeople(async (request, { db, person }) => {
  const rules = z
    .array(ruleSchema)
    .max(50)
    .parse(await body(request));
  const past = await db.query<Past>(
    "SELECT id, tool_name, args FROM calls WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 1000",
    [person.workspace_id],
  );
  return {
    checked: past.rows.length,
    changes: replay(await rulesOf(db, person.workspace_id), rules, past.rows).slice(0, 50),
  };
});
