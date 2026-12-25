"use client";
import { useState } from "react";
import { useLive } from "./api.ts";
import { Shell } from "./shell.tsx";

interface Data {
  check: { ok: boolean; entries: number; head: string; brokenAt?: number };
  entries: { entry: string; hash: string }[];
}

interface Entry {
  seq: number;
  at: string;
  kind: string;
  actor: string;
  data?: { tool?: string; status?: string; note?: string; reason?: string; args?: string };
}

const verbs: Record<string, string> = {
  call: "asked for",
  approve: "approved a call",
  deny: "denied a call",
  send: "sent the call",
  result: "saved the result",
  expired: "closed a call nobody decided on",
  unknown: "gave up on a call that never answered",
  rules: "changed the rules",
  trust: "trusted",
  "tool changed": "changed",
};

export function LogPage() {
  const [saved, setSaved] = useState("");
  const head = /^[0-9a-f]{64}$/.test(saved.trim()) ? `?head=${saved.trim()}` : "";
  const { data, problem } = useLive<Data>(`/api/log${head}`, 5000);
  return (
    <Shell>
      <main className="page narrow stack">
        <div className="row between">
          <h1>Log</h1>
          {/* A download, not a page of this app. */}
          <a className="button" href="/api/log?download" download>
            Download
          </a>
        </div>
        {problem && <p className="notice">{problem}</p>}
        {data && (
          <div className={data.check.ok ? "notice good" : "notice"} aria-live="polite">
            <strong>
              {data.check.ok
                ? `All ${data.check.entries} entries are intact`
                : data.check.brokenAt
                  ? `The log was changed at entry ${data.check.brokenAt}`
                  : "The hash you saved isn't in this log, so it was rewritten"}
            </strong>
            <p className="small">
              Newest hash: <code style={{ overflowWrap: "anywhere" }}>{data.check.head || "none yet"}</code>
            </p>
          </div>
        )}
        <label className="soft small">
          Someone who controls the database could rewrite the whole log. Save the newest hash somewhere else,
          and paste it here later to rule that out.
          <input
            className="mono"
            value={saved}
            onChange={(event) => setSaved(event.target.value)}
            aria-label="Saved hash"
          />
        </label>
        <table className="log">
          <tbody>
            {data?.entries.map(({ entry, hash }) => {
              const { seq, at, actor, kind, data: more } = JSON.parse(entry) as Entry;
              return (
                <tr key={seq}>
                  <td className="num soft">{seq}</td>
                  <td className="soft">{new Date(at).toLocaleTimeString()}</td>
                  <td>
                    <strong>{actor}</strong> {verbs[kind] ?? kind} {more?.tool ?? ""}
                    {more?.status && <span className="soft"> ({more.status})</span>}
                    {more?.note && <div className="soft">{more.note}</div>}
                    {more?.args && <div className="mono">{more.args}</div>}
                  </td>
                  <td className="mono">{hash.slice(0, 10)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </main>
    </Shell>
  );
}
