import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { is } from "drizzle-orm";
import { MySqlTable, getTableConfig } from "drizzle-orm/mysql-core";
import * as schema from "../drizzle/schema";

/**
 * MySQL can return "WHERE a = ? AND b = ? ORDER BY c" from an index only when
 * the index starts with the equality columns (in any order) followed by c.
 * An unfiltered column in between (tenantId, status, createdAt) forces a sort
 * of every matching row on each page load, which grows with each tenant's data.
 *
 * This reads every ordered query in server/db.ts, so a new list read without a
 * serving index fails here rather than in production.
 */

type Read = {
  fn: string;
  table: string;
  required: string[];
  optional: string[];
  order: string[];
};

const tables = new Map<string, MySqlTable>();
for (const [name, value] of Object.entries(schema))
  if (is(value, MySqlTable)) tables.set(name, value);

function sqlColumn(tableIdent: string, property: string): string {
  const table = tables.get(tableIdent) as unknown as Record<
    string,
    { name?: string }
  >;
  const name = table?.[property]?.name;
  if (!name) throw new Error(`Unknown column ${tableIdent}.${property}`);
  return name;
}

function orderedReads(source: string): Read[] {
  const reads: Read[] = [];
  const starts = Array.from(
    source.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)
  );
  starts.forEach((start, i) => {
    const body = source.slice(
      start.index!,
      i + 1 < starts.length ? starts[i + 1].index! : source.length
    );
    for (const order of Array.from(body.matchAll(/\.orderBy\(([^;]*?)\)\s*[.;\n]/g))) {
      const before = body.slice(0, order.index!);
      const from = Array.from(before.matchAll(/\.from\((\w+)\)/g)).at(-1);
      if (!from) continue;
      const ident = from[1];
      if (!tables.has(ident)) continue;
      // The statement runs from the previous ";" to the orderBy call.
      const statement = before.slice(before.lastIndexOf(";") + 1);
      const usesConditions = /\.\.\.conditions/.test(statement);
      const eqs = (text: string) =>
        Array.from(text.matchAll(new RegExp(`eq\\(${ident}\\.(\\w+)`, "g"))).map(
          m => sqlColumn(ident, m[1])
        );
      const required = eqs(statement);
      const optional: string[] = [];
      if (usesConditions) {
        for (const line of before.split("\n")) {
          if (/conditions\s*=\s*\[/.test(line)) required.push(...eqs(line));
          else if (/conditions\.push\(/.test(line)) optional.push(...eqs(line));
        }
      }
      const orderColumns = Array.from(
        order[1].matchAll(new RegExp(`${ident}\\.(\\w+)`, "g"))
      ).map(m => sqlColumn(ident, m[1]));
      reads.push({
        fn: start[1],
        table: ident,
        required: Array.from(new Set(required)),
        optional,
        order: orderColumns,
      });
    }
  });
  return reads;
}

function servingIndexes(tableIdent: string, equal: string[], order: string[]) {
  const config = getTableConfig(tables.get(tableIdent)!);
  const keys = [
    ...config.indexes.map(index => ({
      name: index.config.name,
      columns: index.config.columns.map(column => (column as { name: string }).name),
    })),
    ...config.uniqueConstraints.map(unique => ({
      name: unique.name ?? "unique",
      columns: unique.columns.map(column => column.name),
    })),
  ];
  return keys
    .filter(
      ({ columns }) =>
        columns.length >= equal.length + order.length &&
        equal.every(column => columns.slice(0, equal.length).includes(column)) &&
        order.every((column, k) => columns[equal.length + k] === column)
    )
    .map(({ name }) => name);
}

const reads = orderedReads(
  readFileSync(resolve(process.cwd(), "server/db.ts"), "utf8")
);

describe("list reads are served by an index", () => {
  it("finds the ordered reads it is meant to check", () => {
    const names = reads.map(read => read.fn);
    for (const fn of [
      "getCustomers",
      "getTransactions",
      "getAmlAlerts",
      "getCreditApplications",
      "getChannelSessions",
      "getAgentEvents",
    ])
      expect(names).toContain(fn);
    expect(reads.length).toBeGreaterThanOrEqual(20);
  });

  it("has a serving index for every scoped read, without and with optional filters", () => {
    const unserved: string[] = [];
    for (const read of reads) {
      // Unscoped platform-owner reads are a documented gap (SCALABILITY.md).
      if (read.required.length === 0) continue;
      for (const equal of [
        read.required,
        ...(read.optional.length ? [[...read.required, ...read.optional]] : []),
      ]) {
        if (servingIndexes(read.table, equal, read.order).length === 0)
          unserved.push(
            `${read.fn}: ${read.table}(${[...equal, ...read.order].join(", ")})`
          );
      }
    }
    expect(unserved).toEqual([]);
  });
});
