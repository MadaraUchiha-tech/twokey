import { z } from "zod";
import { appUrl } from "../../../../src/server/context.ts";
import { checkBudget, play } from "../../../../src/server/demo.ts";
import { body, forPeople, HttpError } from "../../../../src/server/http.ts";

export const maxDuration = 120;

export const POST = forPeople(async (request, { db, person, session }) => {
  if (!session.demo) throw new HttpError(404, "This only works in the demo.");
  await checkBudget(db, person.workspace_id);
  return play(session.demo.agent, z.object({ trick: z.string() }).parse(await body(request)).trick);
});

/** For visitors who want to connect an agent of their own to their demo. */
export const GET = forPeople(async (_request, { session }) => {
  if (!session.demo) throw new HttpError(404, "This only works in the demo.");
  return { url: `${appUrl()}/mcp`, token: session.demo.agent };
});
