import { z } from "zod";
import { whoHas } from "../../../src/core/store.ts";
import { database } from "../../../src/server/context.ts";
import { body, checkOrigin, fail, forPeople, HttpError, sessionCookie } from "../../../src/server/http.ts";

const DAY = 86_400;

/** Signs a person in with the token they were given. */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const { token } = z.object({ token: z.string().trim().max(200) }).parse(await body(request));
    const person = await whoHas(database(), "people", token);
    if (!person) throw new HttpError(401, "That token doesn't belong to anyone here.");
    return Response.json(
      { name: person.name },
      { headers: { "Set-Cookie": sessionCookie({ token }, 30 * DAY) } },
    );
  } catch (error) {
    return fail(error);
  }
}

/** In the demo, one visitor plays both people. */
export const PUT = forPeople(async (_request, { session }) => {
  if (!session.demo) throw new HttpError(404, "This only works in the demo.");
  const token = session.demo.people.find((one) => one !== session.token)!;
  return Response.json(
    { ok: true },
    { headers: { "Set-Cookie": sessionCookie({ ...session, token }, DAY / 4) } },
  );
});

export const DELETE = forPeople(async () =>
  Response.json({ ok: true }, { headers: { "Set-Cookie": sessionCookie(undefined, 0) } }),
);
