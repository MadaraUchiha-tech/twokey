import { readdir, readFile } from "node:fs/promises";
import { connect, transaction, type Db } from "../core/db.ts";

export async function migrate(db: Db): Promise<string[]> {
  const folder = new URL("../../migrations/", import.meta.url);
  const files = (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
  return transaction(db, async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(7205759)"); // two deploys at once: one waits
    await tx.query(
      "CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, at timestamptz DEFAULT now())",
    );
    const done = new Set(
      (await tx.query<{ name: string }>("SELECT name FROM migrations")).rows.map((r) => r.name),
    );
    const missing = files.filter((name) => !done.has(name));
    for (const name of missing) {
      await tx.query(await readFile(new URL(name, folder), "utf8"));
      await tx.query("INSERT INTO migrations (name) VALUES ($1)", [name]);
    }
    return missing;
  });
}

if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL first.");
  const db = connect(url, 1);
  const applied = await migrate(db);
  console.log(applied.length ? `Applied ${applied.join(", ")}` : "Nothing to do");
  await db.end();
}
