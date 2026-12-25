import { z } from "zod";
import { decide } from "../../../../src/core/calls.ts";
import { run } from "../../../../src/core/gateway.ts";
import { body, forPeople } from "../../../../src/server/http.ts";

const decision = z.object({
  approve: z.boolean(),
  seen: z.string().max(100),
  note: z.string().max(500).default(""),
});

export const maxDuration = 60;

export const POST = forPeople(async (request, { db, person, id }) => {
  const { approve, seen, note } = decision.parse(await body(request));
  const call = await decide(db, person, id, approve, seen, note);
  // The waiting agent may be faster. Then this does nothing, because only one of the two can claim the call.
  const ran = call.status === "approved" ? await run(db, id) : undefined;
  return { status: (ran ?? call).status };
});
