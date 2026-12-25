import type { Metadata } from "next";
import Link from "next/link";
import { Line, type Stop } from "../src/ui/line.tsx";
import { Logo } from "../src/ui/shell.tsx";
import { StartDemo } from "../src/ui/start.tsx";

export const metadata: Metadata = { title: { absolute: "Twokey: an approval gateway for AI agents" } };
export const dynamic = "force-dynamic";

const passed = (...labels: string[]): Stop[] => labels.map((label) => ({ label, state: "passed" }));
const examples: [string, string, Stop[]][] = [
  ["Refund 12", "Rules say small refunds are fine.", passed("Asked", "Allowed by rules", "Sent", "Done")],
  [
    "Refund 420",
    "Large refunds need two people.",
    [
      ...passed("Asked", "Held by rules", "Asha approved"),
      { label: "Needs another person", state: "waiting" },
      { label: "Sent", state: "ahead" },
      { label: "Result", state: "ahead" },
    ],
  ],
  [
    "Delete a customer",
    "Rules never allow this.",
    [...passed("Asked"), { label: "Stopped by rules", state: "stopped" }],
  ],
];

const points = [
  ["A call is sent at most once", "Two people can press Approve while the agent asks again. One of them gets to send the call, and the others see its result. If the answer gets lost, Twokey says so and doesn't try again."],
  ["You approve exactly what is sent", "An approval belongs to one tool, one version of its description and one set of arguments. If any of them changes, it no longer counts. Hidden characters are shown."],
  ["No model makes the decision", "Rules are plain comparisons, and the first match wins. If a rule can't be checked, for example because a number arrives as text, a person is asked."],
  ["The log shows tampering", "Every step is saved together with the change it describes, and each entry contains the hash of the one before it."],
] as const; // prettier-ignore

export default function Home() {
  const demo = process.env.DEMO === "1";
  return (
    <>
      <header className="bar">
        <Logo />
        <nav aria-label="Main" />
        <Link href="/sign-in">Sign in</Link>
      </header>
      <main>
        <div className="hero">
          <h1>Your agent turns one key. You turn the other.</h1>
          <p>
            Twokey sits between an AI agent and its tools. Safe calls go through, forbidden ones stop, and
            risky ones wait until a person approves.
          </p>
          <div className="row">
            {demo && <StartDemo />}
            <a className="button" href="https://github.com/MadaraUchiha-tech/twokey">
              Read the code
            </a>
          </div>
          <ul className="map">
            {examples.map(([name, why, stops]) => (
              <li key={name}>
                <div>
                  <h3>{name}</h3>
                  <p className="soft small">{why}</p>
                </div>
                <Line stops={stops} />
              </li>
            ))}
          </ul>
        </div>
        <div className="points">
          {points.map(([title, text]) => (
            <section key={title} style={{ margin: 0 }}>
              <h2>{title}</h2>
              <p>{text}</p>
            </section>
          ))}
        </div>
      </main>
    </>
  );
}
