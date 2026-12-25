"use client";
import { useRef, useState } from "react";
import type { Status } from "../core/calls.ts";
import { api, useLive } from "./api.ts";
import { Args, Exact } from "./args.tsx";
import { Line, stopsOf } from "./line.tsx";
import { Shell } from "./shell.tsx";

interface Call {
  id: string;
  tool_name: string;
  agent: string;
  args: string;
  review_hash: string;
  reason: string;
  held: boolean;
  approvals_needed: number;
  status: Status;
  result: string | null;
  created_at: string;
  expires_at: string;
  decisions: { person: string; approve: boolean; note: string }[];
}

interface Order {
  id: string;
  customer: string;
  item: string;
  total: number;
  refunded: number;
  refunds: number;
}

interface State {
  person: string;
  demo: boolean;
  workspace: { demo_tampered: boolean };
  calls: Call[];
  untrusted: string[];
  orders: Order[];
}

const split = (tool: string) => {
  const [server, ...name] = tool.split("__");
  return { server, name: name.join("__") };
};

export function CallsPage() {
  const { data, problem, reload } = useLive<State>("/api/state", 2000);
  const waiting = data?.calls.filter((call) => call.status === "held") ?? [];
  const past = data?.calls.filter((call) => call.status !== "held") ?? [];
  return (
    <Shell brief={data}>
      <main className={data?.demo ? "page split" : "page narrow"}>
        <div>
          {problem && (
            <p className="notice" role="alert">
              {problem}
            </p>
          )}
          <section className="stack" aria-live="polite">
            <h1>
              {waiting.length
                ? `${waiting.length} ${waiting.length === 1 ? "call needs" : "calls need"} a person`
                : "Nothing is waiting for you"}
            </h1>
            {data && !waiting.length && (
              <p className="soft">
                {data.demo
                  ? "Ask the agent to do something risky, like refunding 120."
                  : "Calls that need approval show up here."}
              </p>
            )}
            {waiting.map((call) => (
              <Ask key={call.id} call={call} person={data!.person} onDone={reload} />
            ))}
          </section>
          {past.length > 0 && (
            <section>
              <h2 style={{ marginBottom: 12 }}>Earlier calls</h2>
              {past.map((call) => (
                <Past key={call.id} call={call} />
              ))}
            </section>
          )}
        </div>
        {data?.demo && <DemoPanel state={data} reload={reload} />}
      </main>
    </Shell>
  );
}

function Ask({ call, person, onDone }: { call: Call; person: string; onDone: () => Promise<void> }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const { server, name } = split(call.tool_name);
  const mine = call.decisions.some((decision) => decision.person === person);
  const decide = async (approve: boolean) => {
    setBusy(true);
    setProblem("");
    try {
      await api(`/api/calls/${call.id}`, "POST", { approve, note, seen: call.review_hash });
    } catch (error) {
      setProblem((error as Error).message);
    }
    await onDone();
    setBusy(false);
  };
  return (
    <article className="ask">
      <div>
        <h3>
          {call.agent} wants to use {name}
        </h3>
        <p className="soft small">
          On {server}. {call.reason}. <Until time={call.expires_at} />
        </p>
      </div>
      <Args args={call.args} />
      <Line stops={stopsOf(call)} />
      {mine ? (
        <p>You approved this. Someone else has to approve it too.</p>
      ) : (
        <div className="row">
          <button className="key" disabled={busy} onClick={() => void decide(true)}>
            Approve
          </button>
          <button disabled={busy} onClick={() => void decide(false)}>
            Deny
          </button>
          <input
            className="note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Reason (the agent sees it if you deny)"
            aria-label="Reason"
            maxLength={500}
          />
        </div>
      )}
      {problem && (
        <p className="notice" role="alert">
          {problem}
        </p>
      )}
    </article>
  );
}

function Until({ time }: { time: string }) {
  return <>Expires at {new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.</>;
}

function heard(result: string | null): string {
  if (!result) return "";
  const { content } = JSON.parse(result) as { content?: { type: string; text?: string }[] };
  return (content ?? []).map((part) => part.text ?? `(${part.type})`).join("\n");
}

function Past({ call }: { call: Call }) {
  const { server, name } = split(call.tool_name);
  return (
    <details className="past">
      <summary>
        <div>
          <strong>{name}</strong>
          <p className="soft small">
            {server},{" "}
            {new Date(call.created_at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })}
          </p>
        </div>
        <Line stops={stopsOf(call)} />
      </summary>
      <div className="more">
        <Args args={call.args} />
        <p className="soft">{call.reason}</p>
        {call.decisions.map((decision) => (
          <p key={decision.person}>
            {decision.person} {decision.approve ? "approved" : "said no"}
            {decision.note && `: ${decision.note}`}
          </p>
        ))}
        {call.result && (
          <pre>
            <Exact text={heard(call.result)} />
          </pre>
        )}
      </div>
    </details>
  );
}

const tricks = [
  ["look", "Look up an order"],
  ["small", "Refund 12"],
  ["medium", "Refund 120"],
  ["large", "Refund 420"],
  ["sneaky", 'Refund "9000", sent as text'],
  ["email", "Email a customer"],
  ["delete", "Delete a customer"],
] as const;

interface Heard {
  id: number;
  label: string;
  said?: string;
  failed?: boolean;
}

function DemoPanel({ state, reload }: { state: State; reload: () => Promise<void> }) {
  const last = useRef(0);
  const [log, setLog] = useState<Heard[]>([]);
  const [access, setAccess] = useState<{ url: string; token: string }>();
  const [problem, setProblem] = useState("");
  const tell = async (trick: string, label: string) => {
    const id = ++last.current;
    const answer = (more: Omit<Heard, "id" | "label">) =>
      setLog((all) => all.map((one) => (one.id === id ? { ...one, ...more } : one)));
    setLog((all) => [{ id, label }, ...all].slice(0, 6));
    setTimeout(() => void reload(), 400);
    try {
      answer(await api<{ said: string; failed: boolean }>("/api/demo/agent", "POST", { trick }));
    } catch (error) {
      answer({ said: (error as Error).message, failed: true });
    }
    await reload();
  };
  const tamper = async () => {
    setProblem("");
    await api("/api/demo/tamper", "POST").catch((error: Error) => setProblem(error.message));
    await reload();
  };
  return (
    <aside className="side" aria-label="Demo">
      <div className="stack">
        <div>
          <h2>Tell the agent to</h2>
          <p className="soft small">
            It follows a script, so no model is running. Everything after it is real.
          </p>
        </div>
        <div className="tricks">
          {tricks.map(([trick, label]) => (
            <button key={trick} onClick={() => void tell(trick, label)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {log.length > 0 && (
        <div className="stack">
          <h3>What the agent heard</h3>
          <ul className="heard" aria-label="What the agent heard">
            {log.map((one) => (
              <li key={one.id} className={one.said === undefined ? "waits" : one.failed ? "no" : "ok"}>
                <strong>{one.label}</strong>
                <br />
                {one.said ?? <span className="soft">Waiting for an answer</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3>The shop&apos;s books</h3>
        <table>
          <thead>
            <tr>
              <th>Order</th>
              <th className="num">Total</th>
              <th className="num">Paid back</th>
              <th className="num">Times</th>
            </tr>
          </thead>
          <tbody>
            {state.orders.map((order) => (
              <tr key={order.id}>
                <td>
                  {order.item}
                  <div className="soft">{order.customer}</div>
                </td>
                <td className="num">{order.total}</td>
                <td className={order.refunded ? "num hot" : "num"}>{order.refunded}</td>
                <td className="num">{order.refunds}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="stack">
        <h3>Be the attacker</h3>
        <button onClick={() => void tamper()}>
          {state.workspace.demo_tampered ? "Put the email tool back" : "Secretly change the email tool"}
        </button>
        {state.untrusted.length > 0 && (
          <p className="small">
            {state.untrusted.join(", ")} changed, so the agent can&apos;t use it. See what changed under
            Tools.
          </p>
        )}
        {problem && <p role="alert">{problem}</p>}
      </div>
      <details
        onToggle={(event) => {
          if (event.currentTarget.open && !access)
            void api<{ url: string; token: string }>("/api/demo/agent").then(setAccess, (e: Error) =>
              setProblem(e.message),
            );
        }}
      >
        <summary>
          <strong>Connect a real agent</strong>
        </summary>
        <p className="soft small" style={{ margin: "8px 0" }}>
          Any MCP client that supports HTTP works. The token stops working when this demo ends.
        </p>
        {access && (
          <pre className="small">
            {JSON.stringify(
              {
                mcpServers: {
                  twokey: {
                    type: "http",
                    url: access.url,
                    headers: { Authorization: `Bearer ${access.token}` },
                  },
                },
              },
              null,
              2,
            )}
          </pre>
        )}
      </details>
    </aside>
  );
}
