import { ZodError } from "zod";
import { Refused, type Actor } from "../core/calls.ts";
import type { Db } from "../core/db.ts";
import { whoHas } from "../core/store.ts";
import { database } from "./context.ts";

const COOKIE = "twokey";

/** In a demo the cookie also holds the other person and the agent, so one visitor can play every part. */
export interface Session {
  token: string;
  demo?: { agent: string; people: string[] };
}

export function readSession(request: Request): Session | undefined {
  const cookie = (request.headers.get("cookie") ?? "")
    .split(/;\s*/)
    .find((part) => part.startsWith(`${COOKIE}=`));
  if (!cookie) return undefined;
  try {
    const session = JSON.parse(
      Buffer.from(cookie.slice(COOKIE.length + 1), "base64url").toString(),
    ) as Session;
    return typeof session.token === "string" ? session : undefined;
  } catch {
    return undefined;
  }
}

export function sessionCookie(session: Session | undefined, seconds: number): string {
  const value = session ? Buffer.from(JSON.stringify(session)).toString("base64url") : "";
  const secure = process.env.NODE_ENV === "production" && !process.env.INSECURE_COOKIE ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${session ? seconds : 0}${secure}`;
}

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function fail(error: unknown): Response {
  if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof Refused) return Response.json({ error: error.message }, { status: 409 });
  if (error instanceof ZodError) {
    const issue = error.issues[0]!;
    return Response.json(
      { error: `${issue.path.join(".") || "Request"}: ${issue.message}` },
      { status: 400 },
    );
  }
  console.error(error);
  return Response.json({ error: "Something went wrong on the server." }, { status: 500 });
}

/** Browsers send Origin with every request that changes something, so a different one means another site asked. */
export function checkOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (origin && URL.parse(origin)?.host !== request.headers.get("host"))
    throw new HttpError(403, "This request came from another site.");
}

interface Context {
  db: Db;
  person: Actor;
  session: Session;
  id: string;
}

/** Next leaves `params` out for routes that have none, whatever its types say. */
type Params = { params: Promise<Record<string, string | string[] | undefined> | undefined> };

/** Wraps a route that only a signed-in person may use. */
export function forPeople(work: (request: Request, context: Context) => Promise<unknown>) {
  return async (request: Request, { params }: Params): Promise<Response> => {
    try {
      if (request.method !== "GET") checkOrigin(request);
      const session = readSession(request);
      const db = database();
      const person = session && (await whoHas(db, "people", session.token));
      if (!person) throw new HttpError(401, "Sign in first.");
      const id = String((await params)?.id ?? "");
      if (id && !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "There is nothing here.");
      const answer = await work(request, { db, person, session, id });
      return answer instanceof Response
        ? answer
        : Response.json(answer ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return fail(error);
    }
  };
}

export async function body(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > 100_000) throw new HttpError(413, "That is too large.");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, "That isn't valid JSON.");
  }
}
