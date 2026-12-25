import { Fragment } from "react";

/** Text that would hide or reorder other text. A person must see it, or they approve something else than they think. */
const HIDDEN = /([\p{Cc}\p{Cf}\p{Zl}\p{Zp}])/gu;

export function Exact({ text }: { text: string }) {
  return text
    .split(HIDDEN)
    .map((part, n) =>
      n % 2 === 0 || part === "\n" ? (
        <Fragment key={n}>{part}</Fragment>
      ) : (
        <mark key={n}>{`U+${part.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`}</mark>
      ),
    );
}

export function Args({ args }: { args: string }) {
  const entries = Object.entries(JSON.parse(args) as Record<string, unknown>);
  if (!entries.length) return <p className="soft">No arguments</p>;
  return (
    <dl className="args" tabIndex={0} aria-label="Arguments">
      {entries.map(([key, value]) => (
        <Fragment key={key}>
          <dt>
            <Exact text={key} />
          </dt>
          <dd>
            <Exact text={typeof value === "string" ? `"${value}"` : JSON.stringify(value, null, 2)} />
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}
