import { listTools, withClient } from "../../../src/core/downstream.ts";
import { recordTools, serversOf, toolsOf } from "../../../src/core/store.ts";
import { forPeople } from "../../../src/server/http.ts";

export const GET = forPeople(async (_request, { db, person }) => {
  const servers = await serversOf(db, person.workspace_id);
  const states = await Promise.all(
    servers.map(async (server) => {
      try {
        await withClient(server, async (client) => recordTools(db, server, await listTools(client)));
        return { id: server.id, name: server.name, url: server.url };
      } catch (error) {
        return { id: server.id, name: server.name, url: server.url, problem: (error as Error).message };
      }
    }),
  );
  return { servers: states, tools: await toolsOf(db, person.workspace_id) };
});
