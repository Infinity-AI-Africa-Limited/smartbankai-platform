import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { sql } from "drizzle-orm";
import { getDb } from "./db";
import * as schema from "../drizzle/schema";

// Guards the deployment path rather than the running app. The schema had been
// evolved with `drizzle-kit push` while migrations were never regenerated, so a
// clean `drizzle-kit migrate` built a database the application could not run
// against. Nothing noticed, because CI had no database.

const drizzleDir = resolve(process.cwd(), "drizzle");
const hasDatabase = Boolean(process.env.DATABASE_URL);

function journal(): Array<{ tag: string }> {
  return JSON.parse(readFileSync(resolve(drizzleDir, "meta/_journal.json"), "utf8")).entries;
}

function tablesDeclaredBySchema(): string[] {
  const source = readFileSync(resolve(drizzleDir, "schema.ts"), "utf8");
  return [...source.matchAll(/mysqlTable\(\s*"([^"]+)"/g)].map((m) => m[1]);
}

function tablesCreatedByMigrations(): Set<string> {
  const created = new Set<string>();
  for (const { tag } of journal()) {
    const text = readFileSync(resolve(drizzleDir, `${tag}.sql`), "utf8");
    for (const m of text.matchAll(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?`([^`]+)`/gi)) created.add(m[1]);
  }
  return created;
}

describe("migrations", () => {
  it("create every table the schema declares", () => {
    const created = tablesCreatedByMigrations();
    const missing = tablesDeclaredBySchema().filter((t) => !created.has(t));
    expect(missing, `declared in schema.ts but never created by a migration: ${missing.join(", ")}`).toEqual([]);
  });

  it("leave no SQL file outside the journal", () => {
    // A migration that exists but is never executed reads convincingly and does nothing.
    const journaled = new Set(journal().map(({ tag }) => `${tag}.sql`));
    const walk = (dir: string, prefix = ""): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.name === "meta") return [];
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) return walk(resolve(dir, entry.name), rel);
        return entry.name.endsWith(".sql") ? [rel] : [];
      });
    const orphaned = walk(drizzleDir).filter((f) => !journaled.has(f));
    expect(orphaned, `SQL files not listed in meta/_journal.json: ${orphaned.join(", ")}`).toEqual([]);
  });

  it("have a latest snapshot that matches schema.ts", async () => {
    // The drift guard. Editing schema.ts without generating a migration is what
    // let the chain fall behind; this fails the moment the two disagree.
    const { generateMySQLDrizzleJson } = await import("drizzle-kit/api");
    const snapshots = readdirSync(resolve(drizzleDir, "meta"))
      .filter((f) => /^\d{4}_snapshot\.json$/.test(f))
      .sort();
    const latest = JSON.parse(readFileSync(resolve(drizzleDir, "meta", snapshots.at(-1)!), "utf8"));
    const current: any = await generateMySQLDrizzleJson(schema as Record<string, unknown>);

    const shape = (tables: Record<string, any>) =>
      Object.fromEntries(
        Object.entries(tables)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, table]) => [
            name,
            Object.fromEntries(
              Object.entries(table.columns as Record<string, any>)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([col, c]) => [col, `${c.type}${c.notNull ? " not null" : ""}`]),
            ),
          ]),
      );

    expect(
      shape(current.tables),
      "schema.ts differs from the latest migration snapshot: run `pnpm db:generate` and commit the migration",
    ).toEqual(shape(latest.tables));
  });
});

// The static checks compare files with files. This one asks the database what
// `drizzle-kit migrate` actually built, which is the only way to catch a
// migration that parses but does not produce the schema the code expects.
describe.skipIf(!hasDatabase)("migrations applied to a clean database", () => {
  it("build every table and column the schema declares", async () => {
    const db = await getDb();
    expect(db, "DATABASE_URL is set but no connection was established").not.toBeNull();
    const result = await db!.execute(
      sql`SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE()`,
    );
    const rows = (Array.isArray(result) ? result[0] : result) as Array<Record<string, unknown>>;
    const present = new Set(rows.map((r) => `${String(r.t ?? r.TABLE_NAME)}.${String(r.c ?? r.COLUMN_NAME)}`));

    const { generateMySQLDrizzleJson } = await import("drizzle-kit/api");
    const current: any = await generateMySQLDrizzleJson(schema as Record<string, unknown>);
    const expected = Object.entries(current.tables as Record<string, any>).flatMap(([t, table]) =>
      Object.keys(table.columns).map((c) => `${t}.${c}`),
    );
    const missing = expected.filter((key) => !present.has(key));
    expect(missing, `declared in schema.ts but absent after drizzle-kit migrate: ${missing.join(", ")}`).toEqual([]);
  });
});
