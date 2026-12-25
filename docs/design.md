# Design decisions

## The life of a call

```text
          ┌▶ denied
asked ────┼▶ held ──▶ approved ──▶ running ──▶ done | failed | unknown
          │    └▶ denied | expired    ▲
          └───────────────────────────┘ allowed by a rule
```

All of it lives in one PostgreSQL table. There is no queue and no background worker, so there is nothing that can disagree with the table.

## Sending at most once

Three things may want to send an approved call at the same moment: the person who approved it, the agent's request that has been waiting, and a second request from an agent that got impatient. They all run the same statement:

```sql
UPDATE calls SET status = 'running' WHERE id = $1 AND status = 'approved' RETURNING *
```

PostgreSQL lets one of them change the row. Whoever gets a row back sends the call, and the others get nothing.

The hard part is what comes after. If the connection breaks while a refund is being sent, Twokey can't know whether it was paid. There are two choices: try again and maybe pay twice, or stop and maybe not pay at all. Twokey stops, says so, and leaves it to a person. A call whose process died ends up in the same state after 90 seconds.

"Failed" is only used when the server said no, or when the call never left.

## Decisions lock the call first

`decide` begins with `SELECT ... FOR UPDATE`. I removed that lock in a copy to see whether my tests would notice, and they didn't. The gap: Asha approves and the refund is sent, while Bilal's denial, which started a moment earlier, still sees "held". It overwrites the status and tells Bilal the call was denied. There is a test for it now, and doublebook finds it on its own.

## Approving a hash

The approval request contains a hash of the tool's name, its definition and the arguments, taken from what the browser is showing. The server compares it with the stored call. Just before sending, Twokey asks the server for the tool's definition again and compares that too.

Arguments are stored as canonical JSON text and not as `jsonb`. PostgreSQL may reorder and reformat `jsonb`, and then the hash would no longer describe what is stored.

## Three answers instead of two

A condition can be true, false, or impossible to check. The last one matters most: treating it as false makes "deny if amount > 500" useless against `"9000"`. So:

- an _allow_ rule that can't be checked is skipped
- after a _hold_ or _deny_ rule that can't be checked, the best a call can get is a person's approval

## The same call twice

Agents retry. If a call is still waiting and the same agent sends the same call again, it gets the first one back. A partial unique index makes sure of it, so it also holds when both arrive at once. This only applies to calls that need approval. Two identical calls that a rule allows are two calls.

## The log

Each entry's hash covers the entry and the previous hash. The row that holds the newest hash is locked while an entry is added, so entries of one workspace are written one after the other. That limits how many calls per second one workspace can handle, and I accept that for a tool in which people press buttons.

A trigger refuses updates and deletes, which stops accidents. Someone with full control of the database can switch it off and rebuild the whole chain. The only defence is a hash they can't reach, which is why the Log page shows the newest one and can check a saved one.

## Asking again instead of a live connection

The calls page asks for news every two seconds, and only while it is visible. Server-sent events would be faster, but they need a process that stays alive and a database connection that can listen. This way it runs on small serverless plans, and two seconds are short next to the time a person needs to decide.

## What I left out

- **A model that judges risk.** It could be talked into things, like the agent itself.
- **Automatic retries.** See above.
- **Scanning results for prompt injection.** Filters miss things, and a filter that seems to work is worse than knowing there is none.
