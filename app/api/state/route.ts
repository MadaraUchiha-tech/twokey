import { sweep, type Call } from "../../../src/core/calls.ts";
import { toolsOf } from "../../../src/core/store.ts";
import { forPeople } from "../../../src/server/http.ts";

export interface Decision {
  person: string;
  approve: boolean;
  note: string;
}

/** Everything the calls page shows. It is asked for every two seconds while someone is looking. */
export const GET = forPeople(async (_request, { db, person, session }) => {
  await sweep(db, person.workspace_id);
  const [workspace, calls, tools, orders] = await Promise.all([
    db.query<{ name: string; expires_at: Date | null; demo_tampered: boolean }>(
      "SELECT name, expires_at, demo_tampered FROM workspaces WHERE id = $1",
      [person.workspace_id],
    ),
    db.query<Call & { agent: string; decisions: Decision[] }>(
      `SELECT c.*, a.name AS agent, coalesce((
         SELECT json_agg(json_build_object('person', p.name, 'approve', d.approve, 'note', d.note) ORDER BY d.created_at)
         FROM decisions d JOIN people p ON p.id = d.person_id WHERE d.call_id = c.id), '[]') AS decisions
       FROM calls c JOIN agents a ON a.id = c.agent_id
       WHERE c.workspace_id = $1 ORDER BY (c.status = 'held') DESC, c.created_at DESC LIMIT 60`,
      [person.workspace_id],
    ),
    toolsOf(db, person.workspace_id),
    db.query(
      `SELECT id, customer, item, total::float, refunded::float, refunds FROM demo_orders
       WHERE workspace_id = $1 ORDER BY id`,
      [person.workspace_id],
    ),
  ]);
  return {
    person: person.name,
    workspace: workspace.rows[0],
    demo: Boolean(session.demo),
    calls: calls.rows,
    untrusted: tools
      .filter((tool) => tool.trusted_hash !== tool.definition_hash)
      .map((tool) => tool.full_name),
    orders: orders.rows,
  };
});
