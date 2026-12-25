import type { CSSProperties } from "react";
import type { Status } from "../core/calls.ts";

export type Stop = { label: string; state: "passed" | "waiting" | "stopped" | "lost" | "ahead" };

export function Line({ stops }: { stops: Stop[] }) {
  return (
    <ol className="line">
      {stops.map((stop, n) => (
        <li key={n} className={stop.state} style={{ "--n": n } as CSSProperties}>
          {stop.label}
        </li>
      ))}
    </ol>
  );
}

export interface Trip {
  held: boolean;
  status: Status;
  approvals_needed: number;
  decisions: { person: string; approve: boolean }[];
}

/** Where a call has been, and how far it still has to go. */
export function stopsOf(call: Trip): Stop[] {
  const stops: Stop[] = [{ label: "Asked", state: "passed" }];
  if (call.status === "denied" && !call.held)
    return [...stops, { label: "Stopped by rules", state: "stopped" }];
  stops.push({ label: call.held ? "Held by rules" : "Allowed by rules", state: "passed" });
  for (const decision of call.decisions) {
    if (!decision.approve) return [...stops, { label: `${decision.person} said no`, state: "stopped" }];
    stops.push({ label: `${decision.person} approved`, state: "passed" });
  }
  if (call.status === "expired") return [...stops, { label: "Nobody decided in time", state: "stopped" }];
  if (call.held)
    for (let n = call.decisions.length; n < call.approvals_needed; n++)
      stops.push({
        label: n === call.decisions.length ? (n ? "Needs another person" : "Needs a person") : "And another",
        state: n === call.decisions.length ? "waiting" : "ahead",
      });
  const sent = !["held", "approved"].includes(call.status);
  stops.push({ label: "Sent", state: sent ? "passed" : "ahead" });
  const end: Partial<Record<Status, Stop>> = {
    done: { label: "Done", state: "passed" },
    failed: { label: "Failed", state: "stopped" },
    unknown: { label: "No answer", state: "lost" },
    running: { label: "Running", state: "waiting" },
  };
  return [...stops, end[call.status] ?? { label: "Result", state: "ahead" }];
}
