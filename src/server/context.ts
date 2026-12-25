import { connect, type Db } from "../core/db.ts";

const shared = globalThis as { twokeyDb?: Db };

/** One pool per process, also when the development server reloads this file. */
export function database(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL. See .env.example.");
  return (shared.twokeyDb ??= connect(url, 5));
}

export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return vercel ? `https://${vercel}` : `http://localhost:${process.env.PORT ?? 3000}`;
}

export const demoEnabled = () => process.env.DEMO === "1";
