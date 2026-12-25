import { z } from "zod";
import { trustTool } from "../../../../src/core/store.ts";
import { body, forPeople } from "../../../../src/server/http.ts";

export const POST = forPeople(async (request, { db, person, id }) => {
  const { seen } = z.object({ seen: z.string().max(100) }).parse(await body(request));
  await trustTool(db, person, id, seen);
});
