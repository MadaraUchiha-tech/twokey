import { connect } from "../src/core/db.ts";
import { migrate } from "../src/server/migrate.ts";

export const testUrl =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/postgres";
export const databaseUrl = Object.assign(new URL(testUrl), { pathname: "/twokey_test" }).href;

export default async function setup() {
  const admin = connect(testUrl, 1);
  await admin.query("DROP DATABASE IF EXISTS twokey_test WITH (FORCE)");
  await admin.query("CREATE DATABASE twokey_test");
  await admin.end();
  const db = connect(databaseUrl, 1);
  await migrate(db);
  await db.end();
}
