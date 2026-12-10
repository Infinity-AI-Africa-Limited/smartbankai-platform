import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import {
  servicingNotifications,
  servicingRequests,
} from "../../drizzle/schema";
import type { ServiceRequest } from "../../shared/servicing";
import type { Actor } from "./domain";
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../db", () => ({ getDb: mocks.getDb }));
import { appendEvent, command, durable } from "./repository";

const actor: Actor = {
  id: 12,
  role: "user",
  tenantId: 7,
  isActive: true,
  name: "Synthetic profile",
};
const key = "00000000-0000-4000-8000-000000000002";
const request: ServiceRequest = {
  id: "00000000-0000-4000-8000-000000000001",
  reference: "SR-SYNTHETIC",
  tenantId: 7,
  customerUserId: 12,
  kind: "support",
  subject: "Synthetic support",
  description: "Synthetic description",
  status: "open",
  assignedToUserId: null,
  version: 1,
  createdAt: 1,
  updatedAt: 1,
};

/** TEST-ONLY double. This models one fixed synthetic tenant/actor/key and a transactional
 * snapshot. It is not a SQL emulator or evidence of real MySQL locking/durability. */
function syntheticTransactionDouble() {
  let committed: Record<string, Array<Record<string, unknown>>> = {
    users: [{ ...actor }],
    tenants: [{ id: 7, name: "Synthetic tenant", status: "trial" }],
    servicing_commands: [],
    servicing_events: [],
    servicing_notifications: [],
    servicing_requests: [],
    servicing_scope_locks: [],
  };
  let pending = Promise.resolve();
  const locks: string[] = [];
  const db = {
    async transaction<T>(work: (tx: unknown) => Promise<T>): Promise<T> {
      let unlock!: () => void;
      const next = new Promise<void>(resolve => {
        unlock = resolve;
      });
      const previous = pending;
      pending = next;
      await previous;
      const draft = structuredClone(committed);
      const tx = {
        select() {
          let table = "";
          const query = {
            from(t: Parameters<typeof getTableName>[0]) {
              table = getTableName(t);
              return query;
            },
            where() {
              return query;
            },
            limit() {
              return query;
            },
            for(mode: string) {
              locks.push(`${table}:${mode}`);
              return query;
            },
            then(
              resolve: (rows: Array<Record<string, unknown>>) => unknown,
              reject?: (e: unknown) => unknown
            ) {
              return Promise.resolve(draft[table] ?? []).then(resolve, reject);
            },
          };
          return query;
        },
        insert(t: Parameters<typeof getTableName>[0]) {
          const table = getTableName(t);
          return {
            values(value: Record<string, unknown>) {
              const write = () => {
                (draft[table] ??= []).push(structuredClone(value));
              };
              return {
                onDuplicateKeyUpdate() {
                  if (!draft[table]?.length) write();
                  return Promise.resolve();
                },
                then(
                  resolve: (value: void) => unknown,
                  reject?: (e: unknown) => unknown
                ) {
                  write();
                  return Promise.resolve().then(resolve, reject);
                },
              };
            },
          };
        },
      };
      try {
        const result = await work(tx);
        committed = draft;
        return result;
      } finally {
        unlock();
      }
    },
  };
  return {
    db,
    locks,
    rows: (table: string) => committed[table],
    setActor: (value: Actor) => {
      committed.users = [{ ...value }];
    },
  };
}
beforeEach(() => mocks.getDb.mockReset());

describe("durable servicing command coordinator (synthetic transaction double)", () => {
  it("writes request/event/notification/typed result together and uses row locks", async () => {
    const test = syntheticTransactionDouble();
    mocks.getDb.mockResolvedValue(test.db);
    const result = await command(
      actor,
      7,
      "requests.create",
      { idempotencyKey: key },
      "request",
      async tx => {
        await tx.insert(servicingRequests).values(request);
        await appendEvent(
          tx,
          actor,
          7,
          request.id,
          "request_created",
          "Synthetic internal request opened."
        );
        await tx
          .insert(servicingNotifications)
          .values({
            id: key,
            tenantId: 7,
            recipientUserId: 12,
            requestId: request.id,
            title: "Internal update",
            body: "Synthetic generic update",
            createdAt: 1,
            readAt: null,
          });
        return { kind: "request" as const, value: request };
      }
    );
    expect(result).toEqual({ kind: "request", value: request });
    for (const table of [
      "servicing_requests",
      "servicing_events",
      "servicing_notifications",
      "servicing_commands",
    ])
      expect(test.rows(table)).toHaveLength(1);
    expect(test.locks).toContain("servicing_scope_locks:update");
    expect(test.locks).toContain("users:update");
    expect(test.locks).toContain("servicing_commands:update");
  });
  it("replays the original typed result without running effects twice", async () => {
    const test = syntheticTransactionDouble();
    mocks.getDb.mockResolvedValue(test.db);
    const effect = vi.fn(async tx => {
      await appendEvent(
        tx,
        actor,
        7,
        request.id,
        "request_created",
        "Synthetic event."
      );
      return { kind: "request" as const, value: request };
    });
    const first = await command(
      actor,
      7,
      "requests.create",
      { idempotencyKey: key },
      "request",
      effect
    );
    const replay = await command(
      actor,
      7,
      "requests.create",
      { idempotencyKey: key },
      "request",
      effect
    );
    expect(replay).toEqual(first);
    expect(effect).toHaveBeenCalledTimes(1);
    expect(test.rows("servicing_events")).toHaveLength(1);
    expect(test.rows("servicing_commands")).toHaveLength(1);
  });
  it("serializes two concurrent identical command attempts into one effect", async () => {
    const test = syntheticTransactionDouble();
    mocks.getDb.mockResolvedValue(test.db);
    const effect = vi.fn(async tx => {
      await appendEvent(
        tx,
        actor,
        7,
        request.id,
        "request_created",
        "Synthetic concurrent event."
      );
      return { kind: "request" as const, value: request };
    });
    const results = await Promise.all([
      command(
        actor,
        7,
        "requests.create",
        { idempotencyKey: key },
        "request",
        effect
      ),
      command(
        actor,
        7,
        "requests.create",
        { idempotencyKey: key },
        "request",
        effect
      ),
    ]);
    expect(results[0]).toEqual(results[1]);
    expect(effect).toHaveBeenCalledTimes(1);
    expect(test.rows("servicing_events")).toHaveLength(1);
  });
  it("rejects changed operation/payload under the same key without creating events", async () => {
    const test = syntheticTransactionDouble();
    mocks.getDb.mockResolvedValue(test.db);
    const work = async () => ({ kind: "request" as const, value: request });
    await command(
      actor,
      7,
      "requests.create",
      { idempotencyKey: key },
      "request",
      work
    );
    await expect(
      command(
        actor,
        7,
        "requests.update",
        { idempotencyKey: key },
        "request",
        work
      )
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      command(
        actor,
        7,
        "requests.create",
        { idempotencyKey: key, subject: "Changed" } as {
          idempotencyKey: string;
        },
        "request",
        work
      )
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(test.rows("servicing_commands")).toHaveLength(1);
    expect(test.rows("servicing_events")).toHaveLength(0);
  });
  it("rolls back all writes on an effect failure and permits a same-key retry", async () => {
    const test = syntheticTransactionDouble();
    mocks.getDb.mockResolvedValue(test.db);
    await expect(
      durable(() =>
        command<{ kind: "request"; value: ServiceRequest }>(
          actor,
          7,
          "requests.create",
          { idempotencyKey: key },
          "request",
          async tx => {
            await tx.insert(servicingRequests).values(request);
            await appendEvent(
              tx,
              actor,
              7,
              request.id,
              "request_created",
              "Synthetic rollback event."
            );
            await tx
              .insert(servicingNotifications)
              .values({
                id: key,
                tenantId: 7,
                recipientUserId: 12,
                title: "Internal update",
                body: "Synthetic",
                createdAt: 1,
              });
            throw new Error("synthetic driver failure");
          }
        )
      )
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
    for (const table of [
      "servicing_requests",
      "servicing_events",
      "servicing_notifications",
      "servicing_commands",
    ])
      expect(test.rows(table)).toHaveLength(0);
    await expect(
      command(
        actor,
        7,
        "requests.create",
        { idempotencyKey: key },
        "request",
        async () => ({ kind: "request" as const, value: request })
      )
    ).resolves.toMatchObject({ value: request });
    expect(test.rows("servicing_commands")).toHaveLength(1);
  });
  it("rechecks persisted active role and membership before serving an idempotency result", async () => {
    const test = syntheticTransactionDouble();
    mocks.getDb.mockResolvedValue(test.db);
    const work = async () => ({ kind: "request" as const, value: request });
    await command(
      actor,
      7,
      "requests.create",
      { idempotencyKey: key },
      "request",
      work
    );
    for (const changed of [
      { ...actor, isActive: false },
      { ...actor, tenantId: 8 },
      { ...actor, role: "analyst" as const },
    ]) {
      test.setActor(changed);
      await expect(
        command(
          actor,
          7,
          "requests.create",
          { idempotencyKey: key },
          "request",
          work
        )
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(test.rows("servicing_commands")).toHaveLength(1);
  });
});
