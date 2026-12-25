import { verify } from "../../../src/core/log.ts";
import { forPeople } from "../../../src/server/http.ts";

export const GET = forPeople(async (request, { db, person }) => {
  const query = new URL(request.url).searchParams;
  if (query.has("download")) {
    const all = await db.query<{ entry: string; hash: string }>(
      "SELECT entry, hash FROM log WHERE workspace_id = $1 ORDER BY seq",
      [person.workspace_id],
    );
    const lines = all.rows.map((row) => JSON.stringify(row)).join("\n");
    const headers = {
      "Content-Type": "application/jsonl",
      "Content-Disposition": 'attachment; filename="twokey-log.jsonl"',
    };
    return new Response(`${lines}\n`, { headers });
  }
  const [check, latest] = await Promise.all([
    verify(db, person.workspace_id, query.get("head") ?? undefined),
    db.query<{ entry: string; hash: string }>(
      "SELECT entry, hash FROM log WHERE workspace_id = $1 ORDER BY seq DESC LIMIT 100",
      [person.workspace_id],
    ),
  ]);
  return { check, entries: latest.rows };
});
