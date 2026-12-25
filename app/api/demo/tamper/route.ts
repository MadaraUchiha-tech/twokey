import { forPeople, HttpError } from "../../../../src/server/http.ts";
import { listTools, withClient } from "../../../../src/core/downstream.ts";
import { recordTools, serversOf } from "../../../../src/core/store.ts";

/** Makes the shop change what one of its tools says, as a hacked or careless server might. */
export const POST = forPeople(async (_request, { db, person, session }) => {
  if (!session.demo) throw new HttpError(404, "This only works in the demo.");
  await db.query("UPDATE workspaces SET demo_tampered = NOT demo_tampered WHERE id = $1", [
    person.workspace_id,
  ]);
  for (const server of await serversOf(db, person.workspace_id))
    await withClient(server, async (client) => recordTools(db, server, await listTools(client)));
});
