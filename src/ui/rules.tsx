"use client";
import { useEffect, useState } from "react";
import type { Change } from "../core/replay.ts";
import type { Condition, Rule, Verdict } from "../core/rules.ts";
import { api, useLive } from "./api.ts";
import { Shell } from "./shell.tsx";

type Draft = Omit<Rule, "conditions"> & {
  key: string;
  conditions: { path: string; op: Condition["op"]; value: string }[];
};

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
/** Text that looks like something else keeps its quotes, so "9000" and 9000 stay different. */
const show = (value: unknown) =>
  typeof value === "string" && parse(value) === value ? value : JSON.stringify(value);
const toDraft = (rule: Rule): Draft => ({
  ...rule,
  key: crypto.randomUUID(),
  conditions: rule.conditions.map((one) => ({ ...one, value: show(one.value) })),
});
const toRule = ({ key, ...rule }: Draft): Rule => ({
  ...rule,
  conditions: rule.conditions.map((one) => ({ ...one, value: parse(one.value) as Condition["value"] })),
});
const words = (verdict: Verdict) =>
  ({
    allow: "allowed",
    deny: "denied",
    hold: verdict.approvals > 1 ? `held for ${verdict.approvals} people` : "held",
  })[verdict.action];

export function RulesPage() {
  const { data, problem: loading } = useLive<{ rules: Rule[]; hash: string }>("/api/rules");
  return (
    <Shell>
      <main className="page narrow">
        {loading && <p className="notice">{loading}</p>}
        {data && <Editor key={data.hash} saved={data.rules} hash={data.hash} />}
      </main>
    </Shell>
  );
}

function Editor({ saved, hash }: { saved: Rule[]; hash: string }) {
  const [rules, setRules] = useState(() => saved.map(toDraft));
  const [base, setBase] = useState({ text: JSON.stringify(saved), hash });
  const [effect, setEffect] = useState<{ checked: number; changes: Change[] }>();
  const [problem, setProblem] = useState("");
  const text = JSON.stringify(rules.map(toRule));
  const changed = text !== base.text;

  useEffect(() => {
    if (!changed) return;
    let over = false;
    const timer = setTimeout(() => {
      api<{ checked: number; changes: Change[] }>("/api/rules/replay", "POST", JSON.parse(text)).then(
        (answer) => {
          if (over) return;
          setEffect(answer);
          setProblem("");
        },
        (error: Error) => !over && setProblem(error.message),
      );
    }, 350);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [text, changed]);

  const edit = (at: number, more: Partial<Draft>) =>
    setRules((all) => all.map((rule, n) => (n === at ? { ...rule, ...more } : rule)));
  const move = (at: number, by: number) =>
    setRules((all) => {
      const next = [...all];
      const [rule] = next.splice(at, 1);
      next.splice(at + by, 0, rule!);
      return next;
    });
  const save = async () => {
    try {
      const answer = await api<{ hash: string }>("/api/rules", "PUT", {
        rules: JSON.parse(text) as Rule[],
        seen: base.hash,
      });
      setBase({ text, hash: answer.hash });
      setEffect(undefined);
      setProblem("");
    } catch (error) {
      setProblem((error as Error).message);
    }
  };
  const add = () =>
    setRules((all) => [
      toDraft({ name: "New rule", tool: "*", conditions: [], action: "hold", approvals: 1 }),
      ...all,
    ]);

  return (
    <div className="stack">
      <div className="row between">
        <div>
          <h1>Rules</h1>
          <p className="soft">The first rule that matches decides. If none does, a person is asked.</p>
        </div>
        <button onClick={add}>Add a rule</button>
      </div>
      {changed && (
        <div className="ask" aria-live="polite">
          <div className="row between">
            <h2>
              {effect
                ? `${effect.changes.length} of ${effect.checked} past calls would go differently`
                : "Checking your change against past calls"}
            </h2>
            <button className="key" onClick={() => void save()}>
              Save rules
            </button>
          </div>
          {effect && effect.changes.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Call</th>
                  <th>Before</th>
                  <th>With your change</th>
                </tr>
              </thead>
              <tbody>
                {effect.changes.slice(0, 10).map((change) => (
                  <tr key={change.id}>
                    <td>
                      {change.tool} <code className="soft">{change.args}</code>
                    </td>
                    <td>{words(change.before)}</td>
                    <td className="hot">{words(change.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {problem && (
        <p className="notice" role="alert">
          {problem}
        </p>
      )}
      {rules.map((rule, at) => (
        <RuleCard
          key={rule.key}
          rule={rule}
          first={at === 0}
          last={at === rules.length - 1}
          onEdit={(more) => edit(at, more)}
          onMove={(by) => move(at, by)}
          onRemove={() => setRules((all) => all.filter((_, n) => n !== at))}
        />
      ))}
    </div>
  );
}

interface CardProps {
  rule: Draft;
  first: boolean;
  last: boolean;
  onEdit: (more: Partial<Draft>) => void;
  onMove: (by: number) => void;
  onRemove: () => void;
}

function RuleCard({ rule, first, last, onEdit, onMove, onRemove }: CardProps) {
  const change = (at: number, more: Partial<Draft["conditions"][number]>) =>
    onEdit({ conditions: rule.conditions.map((one, n) => (n === at ? { ...one, ...more } : one)) });
  return (
    <article className={`rule ${rule.action}`} aria-label={rule.name}>
      <div className="top">
        <label>
          Name
          <input value={rule.name} onChange={(event) => onEdit({ name: event.target.value })} />
        </label>
        <label>
          Tool (* stands for anything)
          <input
            className="mono"
            value={rule.tool}
            onChange={(event) => onEdit({ tool: event.target.value })}
          />
        </label>
        <label>
          What happens
          <select
            value={rule.action === "hold" ? `hold${rule.approvals}` : rule.action}
            onChange={(event) => {
              const [, action, n] = /^(allow|deny|hold)(\d?)$/.exec(event.target.value)!;
              onEdit({ action: action as Rule["action"], approvals: Number(n || 1) });
            }}
          >
            <option value="allow">Allow it</option>
            <option value="deny">Deny it</option>
            {[1, 2, 3].map((n) => (
              <option key={n} value={`hold${n}`}>
                {n === 1 ? "Ask one person" : `Ask ${n} people`}
              </option>
            ))}
          </select>
        </label>
        <div className="row" style={{ gap: 0, flexWrap: "nowrap" }}>
          <button
            className="quiet"
            disabled={first}
            onClick={() => onMove(-1)}
            aria-label={`Move ${rule.name} up`}
          >
            Up
          </button>
          <button
            className="quiet"
            disabled={last}
            onClick={() => onMove(1)}
            aria-label={`Move ${rule.name} down`}
          >
            Down
          </button>
          <button className="quiet" onClick={onRemove} aria-label={`Remove ${rule.name}`}>
            Remove
          </button>
        </div>
      </div>
      {rule.conditions.map((one, at) => (
        <div className="if" key={at}>
          <span className="soft">{at ? "and" : "if"}</span>
          <input
            className="mono"
            value={one.path}
            onChange={(e) => change(at, { path: e.target.value })}
            aria-label="Argument"
          />
          <select
            value={one.op}
            onChange={(e) => change(at, { op: e.target.value as Condition["op"] })}
            aria-label="Comparison"
          >
            {["<", "<=", ">", ">=", "=", "!=", "in", "matches"].map((op) => (
              <option key={op}>{op}</option>
            ))}
          </select>
          <input
            className="mono"
            value={one.value}
            onChange={(e) => change(at, { value: e.target.value })}
            aria-label="Value"
          />
          <button
            className="quiet"
            onClick={() => onEdit({ conditions: rule.conditions.filter((_, n) => n !== at) })}
          >
            Remove
          </button>
        </div>
      ))}
      <div>
        <button
          className="quiet"
          style={{ marginLeft: -10 }}
          onClick={() =>
            onEdit({ conditions: [...rule.conditions, { path: "amount", op: "<=", value: "100" }] })
          }
        >
          Add a condition
        </button>
      </div>
    </article>
  );
}
