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

type Column = {
  name: string;
  type: string;
  notNull: boolean;
  autoincrement?: boolean;
  default?: unknown;
  onUpdate?: boolean;
};
type Table = {
  columns: Record<string, Column>;
  indexes?: Record<string, { name: string; columns: string[]; isUnique?: boolean }>;
  uniqueConstraints?: Record<string, { name: string; columns: string[] }>;
  compositePrimaryKeys?: Record<string, { name: string; columns: string[] }>;
};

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

async function snapshotOfSchema(): Promise<{ tables: Record<string, Table>; views: unknown }> {
  const { generateMySQLDrizzleJson } = await import("drizzle-kit/api");
  return (await generateMySQLDrizzleJson(schema as Record<string, unknown>)) as never;
}

/** Every index MySQL should hold for a table, keyed by the name MySQL reports. */
function expectedIndexes(table: Table) {
  const out: Record<string, { unique: boolean; columns: string[] }> = {};
  for (const pk of Object.values(table.compositePrimaryKeys ?? {})) out.PRIMARY = { unique: true, columns: pk.columns };
  for (const u of Object.values(table.uniqueConstraints ?? {})) out[u.name] = { unique: true, columns: u.columns };
  for (const i of Object.values(table.indexes ?? {})) out[i.name] = { unique: Boolean(i.isUnique), columns: i.columns };
  return out;
}

/** The COLUMN_DEFAULT MySQL reports for a drizzle default, or null for none. */
function expectedDefault(value: unknown): string | null {
  if (value === undefined) return null;
  if (value === true) return "1";
  if (value === false) return "0";
  if (typeof value === "number") return String(value);
  const text = String(value);
  if (/^\(?now\(\)\)?$/i.test(text)) return "CURRENT_TIMESTAMP";
  return text.replace(/^'([\s\S]*)'$/, "$1");
}

function sameDefault(expected: string | null, actual: unknown): boolean {
  if (expected === null) return actual === null || actual === undefined;
  const got = String(actual ?? "");
  if (expected === "CURRENT_TIMESTAMP") return /^(current_timestamp(\(\))?|\(?now\(\)\)?)$/i.test(got);
  return got === expected;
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

  it("have a latest snapshot that matches schema.ts in every property", async () => {
    // The drift guard. Editing schema.ts without generating a migration is what
    // let the chain fall behind. Both sides come from the same drizzle-kit
    // serializer, so this compares everything that describes the database:
    // types, nullability, defaults, update behaviour, keys, constraints, indexes.
    const snapshots = readdirSync(resolve(drizzleDir, "meta"))
      .filter((f) => /^\d{4}_snapshot\.json$/.test(f))
      .sort();
    const latest = JSON.parse(readFileSync(resolve(drizzleDir, "meta", snapshots.at(-1)!), "utf8"));
    const current = await snapshotOfSchema();
    const hint = "schema.ts differs from the latest migration snapshot: run `pnpm db:generate` and commit the migration";
    expect(current.tables, hint).toEqual(latest.tables);
    expect(current.views ?? {}, hint).toEqual(latest.views ?? {});
  });
});

// The static checks compare files with files. These ask the database what
// `drizzle-kit migrate` actually built, which is the only way to catch a
// migration - particularly a hand-written one - that parses but does not
// produce the schema the code expects.
describe.skipIf(!hasDatabase)("migrations applied to a clean database", () => {
  async function rows(query: ReturnType<typeof sql>) {
    const db = await getDb();
    expect(db, "DATABASE_URL is set but no connection was established").not.toBeNull();
    const result = await db!.execute(query);
    return (Array.isArray(result) ? result[0] : result) as Array<Record<string, unknown>>;
  }

  it("build every column exactly as the schema declares", async () => {
    const { tables } = await snapshotOfSchema();
    const actual = await rows(sql`
      SELECT TABLE_NAME AS t, COLUMN_NAME AS c, COLUMN_TYPE AS type, IS_NULLABLE AS nullable,
             COLUMN_DEFAULT AS dflt, EXTRA AS extra
      FROM information_schema.columns WHERE table_schema = DATABASE()`);
    const byKey = new Map(actual.map((r) => [`${r.t}.${r.c}`, r]));

    const problems: string[] = [];
    for (const [tableName, table] of Object.entries(tables)) {
      for (const column of Object.values(table.columns)) {
        const key = `${tableName}.${column.name}`;
        const row = byKey.get(key);
        if (!row) { problems.push(`${key}: missing`); continue; }
        const wantType = column.type === "boolean" ? "tinyint(1)" : column.type.toLowerCase();
        const gotType = String(row.type).toLowerCase().replace(/',\s+'/g, "','");
        if (gotType !== wantType) problems.push(`${key}: type ${gotType}, schema ${wantType}`);
        if ((row.nullable === "NO") !== column.notNull) problems.push(`${key}: nullable=${row.nullable}, schema notNull=${column.notNull}`);
        const wantDefault = expectedDefault(column.default);
        if (!sameDefault(wantDefault, row.dflt)) problems.push(`${key}: default ${row.dflt}, schema ${wantDefault}`);
        const extra = String(row.extra ?? "");
        if (/auto_increment/i.test(extra) !== Boolean(column.autoincrement)) problems.push(`${key}: auto_increment mismatch (${extra})`);
        if (/on update/i.test(extra) !== Boolean(column.onUpdate)) problems.push(`${key}: on-update mismatch (${extra})`);
      }
      const declared = new Set(Object.values(table.columns).map((c) => c.name));
      for (const r of actual) {
        if (r.t === tableName && !declared.has(String(r.c))) problems.push(`${tableName}.${r.c}: in the database but not in schema.ts`);
      }
    }
    expect(problems, `migrated database differs from schema.ts:\n  ${problems.join("\n  ")}`).toEqual([]);
  });

  it("build every key, unique constraint and index exactly as the schema declares", async () => {
    const { tables } = await snapshotOfSchema();
    const actual = await rows(sql`
      SELECT TABLE_NAME AS t, INDEX_NAME AS name, NON_UNIQUE AS nonUnique, COLUMN_NAME AS c, SEQ_IN_INDEX AS seq
      FROM information_schema.statistics WHERE table_schema = DATABASE()
      ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`);
    const built: Record<string, Record<string, { unique: boolean; columns: string[] }>> = {};
    for (const r of actual) {
      const table = (built[String(r.t)] ??= {});
      const index = (table[String(r.name)] ??= { unique: Number(r.nonUnique) === 0, columns: [] });
      index.columns.push(String(r.c));
    }
    const problems: string[] = [];
    for (const [tableName, table] of Object.entries(tables)) {
      const want = expectedIndexes(table);
      const got = built[tableName] ?? {};
      for (const [name, index] of Object.entries(want)) {
        const have = got[name];
        if (!have) problems.push(`${tableName}.${name}: missing`);
        else if (JSON.stringify(have) !== JSON.stringify(index)) {
          problems.push(`${tableName}.${name}: built ${JSON.stringify(have)}, schema ${JSON.stringify(index)}`);
        }
      }
      for (const name of Object.keys(got)) {
        if (!want[name]) problems.push(`${tableName}.${name}: in the database but not in schema.ts`);
      }
    }
    expect(problems, `migrated database keys differ from schema.ts:\n  ${problems.join("\n  ")}`).toEqual([]);
  });
});
