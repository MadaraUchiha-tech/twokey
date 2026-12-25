"use client";
import { useState } from "react";
import { api, useLive } from "./api.ts";
import { Exact } from "./args.tsx";
import { Shell } from "./shell.tsx";

interface Tool {
  id: string;
  server_id: string;
  name: string;
  definition: string;
  definition_hash: string;
  trusted_definition: string | null;
  trusted_hash: string | null;
}

interface Data {
  servers: { id: string; name: string; url: string; problem?: string }[];
  tools: Tool[];
}

type Part = { text: string; kind: "same" | "added" | "removed" };

/** Longest common subsequence, line by line. */
export function diff(before: string[], after: string[]): Part[] {
  const best = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
  for (let a = before.length - 1; a >= 0; a--)
    for (let b = after.length - 1; b >= 0; b--)
      best[a]![b] =
        before[a] === after[b] ? best[a + 1]![b + 1]! + 1 : Math.max(best[a + 1]![b]!, best[a]![b + 1]!);
  const parts: Part[] = [];
  let [a, b] = [0, 0];
  while (a < before.length || b < after.length) {
    if (a < before.length && b < after.length && before[a] === after[b]) {
      parts.push({ text: before[a]!, kind: "same" });
      a++;
      b++;
    } else if (b === after.length || (a < before.length && best[a + 1]![b]! >= best[a]![b + 1]!)) {
      parts.push({ text: before[a++]!, kind: "removed" });
    } else {
      parts.push({ text: after[b++]!, kind: "added" });
    }
  }
  return parts;
}

const lines = (definition: string | null) =>
  definition ? JSON.stringify(JSON.parse(definition), null, 2).split("\n").slice(0, 600) : [];

export function ToolsPage() {
  const { data, problem, reload } = useLive<Data>("/api/tools", 10_000);
  const [failed, setFailed] = useState("");
  const trust = async (tool: Tool) => {
    setFailed("");
    await api(`/api/tools/${tool.id}`, "POST", { seen: tool.definition_hash }).catch((error: Error) =>
      setFailed(error.message),
    );
    await reload();
  };
  return (
    <Shell>
      <main className="page narrow">
        <h1>Tools</h1>
        <p className="soft">
          Agents choose tools by their descriptions, so a changed description can change what an agent does.
          Agents only get the version you trusted.
        </p>
        {(problem || failed) && <p className="notice">{problem || failed}</p>}
        {data?.servers.map((server) => (
          <section key={server.id}>
            <h2>{server.name}</h2>
            <p className="soft small">{server.url}</p>
            {server.problem && <p className="notice">Can&apos;t reach this server: {server.problem}</p>}
            <div style={{ marginTop: 14 }}>
              {data.tools
                .filter((tool) => tool.server_id === server.id)
                .sort(
                  (a, b) =>
                    Number(a.trusted_hash === a.definition_hash) -
                    Number(b.trusted_hash === b.definition_hash),
                )
                .map((tool) => (
                  <ToolRow key={tool.id} tool={tool} onTrust={() => trust(tool)} />
                ))}
            </div>
          </section>
        ))}
      </main>
    </Shell>
  );
}

function ToolRow({ tool, onTrust }: { tool: Tool; onTrust: () => Promise<void> }) {
  const trusted = tool.trusted_hash === tool.definition_hash;
  const { description } = JSON.parse(tool.definition) as { description?: string };
  if (trusted)
    return (
      <div className="tool" style={{ gap: 2 }}>
        <h3>{tool.name}</h3>
        <p className="soft">
          <Exact text={description ?? "No description"} />
        </p>
      </div>
    );
  return (
    <div className="ask" style={{ marginBottom: 16 }}>
      <div>
        <h3>{tool.trusted_hash ? `${tool.name} has changed` : `${tool.name} is new`}</h3>
        <p className="soft">
          Agents can&apos;t use it until someone trusts {tool.trusted_hash ? "the new version" : "it"}.
        </p>
      </div>
      <pre className="diff">
        {diff(lines(tool.trusted_definition), lines(tool.definition)).map((part, n) => (
          <span key={n} className={part.kind}>
            {part.kind === "added" ? "+ " : part.kind === "removed" ? "- " : "  "}
            <Exact text={part.text} />
          </span>
        ))}
      </pre>
      <div>
        <button className="key" onClick={() => void onTrust()}>
          Trust {tool.trusted_hash ? "the new version" : "this tool"}
        </button>
      </div>
    </div>
  );
}
