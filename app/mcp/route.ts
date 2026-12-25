import { handleMcp } from "../../src/core/gateway.ts";
import { database } from "../../src/server/context.ts";
import { fail } from "../../src/server/http.ts";

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const waitMs = Number(process.env.WAIT_SECONDS ?? 20) * 1000;
    return await handleMcp(database(), request, { waitMs });
  } catch (error) {
    return fail(error);
  }
}

/** Twokey never starts a conversation itself, so there is no stream to open. */
export const GET = () => Response.json({ error: "Use POST." }, { status: 405, headers: { Allow: "POST" } });
