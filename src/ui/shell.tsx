"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { api, useLive } from "./api.ts";

export function Logo() {
  return (
    <Link href="/" className="logo">
      <svg width="34" height="22" viewBox="0 0 34 22" aria-hidden="true">
        <g fill="none" stroke="var(--brass)" strokeWidth="3.4">
          <circle cx="8" cy="11" r="5.4" />
          <circle cx="26" cy="11" r="5.4" />
        </g>
        <path d="M8 8v6M26 8v6" stroke="var(--ink)" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
      Twokey
    </Link>
  );
}

const pages = [
  ["/calls", "Calls"],
  ["/rules", "Rules"],
  ["/tools", "Tools"],
  ["/log", "Log"],
] as const;

interface Brief {
  person: string;
  demo: boolean;
  calls: { status: string }[];
  untrusted: string[];
}

export function Shell({ children, brief }: { children: ReactNode; brief?: Brief | undefined }) {
  const path = usePathname();
  const { data } = useLive<Brief>("/api/state", brief ? undefined : 5000);
  const now = brief ?? data;
  const counts: Record<string, number> = {
    "/calls": now?.calls.filter((call) => call.status === "held").length ?? 0,
    "/tools": now?.untrusted.length ?? 0,
  };
  return (
    <>
      <header className="bar">
        <Logo />
        <nav aria-label="Main">
          {pages.map(([href, name]) => (
            <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
              {name}
              {counts[href] ? <span className="count">{counts[href]}</span> : null}
            </Link>
          ))}
        </nav>
        {now && (
          <div className="row">
            <span>
              <span className="soft">You are</span> <strong>{now.person}</strong>
            </span>
            {now.demo ? (
              <button onClick={() => void api("/api/session", "PUT").then(() => location.reload())}>
                Switch to {now.person === "Asha" ? "Bilal" : "Asha"}
              </button>
            ) : (
              <button onClick={() => void api("/api/session", "DELETE").then(() => location.assign("/"))}>
                Sign out
              </button>
            )}
          </div>
        )}
      </header>
      {children}
    </>
  );
}
