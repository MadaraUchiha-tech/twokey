import { createDemo } from "../../../src/core/workspace.ts";
import { appUrl, database, demoEnabled } from "../../../src/server/context.ts";
import { makeRoom } from "../../../src/server/demo.ts";
import { checkOrigin, fail, HttpError, sessionCookie } from "../../../src/server/http.ts";

const HOURS = 6;

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    if (!demoEnabled()) throw new HttpError(404, "The demo is switched off here.");
    const db = database();
    await makeRoom(db);
    const { agent, people } = await createDemo(db, appUrl(), HOURS);
    const tokens = people.map((person) => person.token);
    const session = { token: tokens[0]!, demo: { agent: agent.token, people: tokens } };
    return Response.json({ ok: true }, { headers: { "Set-Cookie": sessionCookie(session, HOURS * 3600) } });
  } catch (error) {
    return fail(error);
  }
}
