import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../db", () => ({ getDb: mocks.getDb }));
import { servicingRouter } from "./router";

const key = "00000000-0000-4000-8000-000000000002";
function caller(
  role: "user" | "analyst" | "tenant_admin" | "platform_owner" = "user",
  active = true,
  tenantId: number | null = 7
) {
  const user = {
    id: 12,
    name: "Synthetic user",
    role,
    isActive: active,
    tenantId,
    openId: "synthetic",
    email: null,
    loginMethod: "test",
    createdAt: new Date(0),
    updatedAt: new Date(0),
    lastSignedIn: new Date(0),
  };
  const ctx = { user, req: { headers: {} }, res: {} } as TrpcContext;
  return servicingRouter.createCaller(ctx);
}
const request = {
  kind: "support" as const,
  subject: "Sample issue",
  description: "Internal synthetic issue",
  idempotencyKey: key,
};
beforeEach(() => {
  mocks.getDb.mockReset();
  mocks.getDb.mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());

describe("servicing tRPC negative authorization before durable reads", () => {
  it("rejects inactive users across read and mutation endpoints before touching SQL", async () => {
    const client = caller("user", false);
    await expect(client.context()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(client.notifications.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(client.directory()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(client.requests.create(request)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("blocks customers from reviews, foreign tenant reads, settings, audit and billing", async () => {
    const client = caller();
    await expect(
      client.requests.create({ ...request, kind: "fraud_review" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      client.requests.create({ ...request, tenantId: 8 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(client.requests.list({ tenantId: 8 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      client.requests.list({ kind: "report" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(client.settings.get({})).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(client.audit.list({})).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(client.billing.list({})).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("blocks tenant staff from cross-tenant operations and owner billing", async () => {
    const client = caller("analyst");
    await expect(client.requests.list({ tenantId: 8 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      client.requests.create({ ...request, kind: "aml_review", tenantId: 8 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(client.settings.get({ tenantId: 8 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      client.settings.save({
        expectedVersion: 0,
        reviewThreshold: 50,
        escalationThreshold: 80,
        inAppEnabled: true,
        reason: "Synthetic setting test",
        idempotencyKey: key,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      client.billing.create({
        tenantId: 7,
        period: "2026-12",
        amount: "1.00",
        idempotencyKey: key,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("requires owner selection for report and settings writes/reads", async () => {
    const client = caller("platform_owner", true, null);
    await expect(
      client.requests.create({ ...request, kind: "report" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(client.settings.get({})).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
});

describe("servicing tRPC bounded contracts and honest disconnection", () => {
  it("rejects unknown payloads and unbounded free-text before SQL", async () => {
    const client = caller();
    await expect(
      client.requests.create({
        ...request,
        rawPayload: "do not retain",
      } as typeof request)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      client.requests.create({ ...request, description: "12345678901" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(client.requests.list({ limit: 101 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      client.requests.update({
        id: key,
        expectedVersion: 1,
        idempotencyKey: key,
        action: "reply",
        message: "OTP: 123456",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("disconnects explicit sample directory mutations in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const client = caller();
    await expect(client.initializeDirectory()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    await expect(
      client.saveBeneficiaryDraft({
        name: "Sample beneficiary",
        bank: "Sample bank",
        accountSuffix: "1234",
      })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("never substitutes memory when SQL is absent", async () => {
    const client = caller();
    await expect(client.requests.list({})).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
    });
    await expect(client.requests.create(request)).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
    });
    await expect(client.directory()).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
    });
  });
  it("does not expose raw driver errors or credentials", async () => {
    mocks.getDb.mockRejectedValue(
      new Error("mysql://secret:password@private-host?token=unsafe")
    );
    const error = await caller()
      .requests.list({})
      .catch(e => e);
    expect(error.code).toBe("SERVICE_UNAVAILABLE");
    expect(error.message).not.toMatch(
      /secret|private-host|mysql:|token=unsafe/
    );
    expect(error.cause).toBeUndefined();
  });
  it("permits only the existing sandbox owner scope-zero rule", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("SMARTBANK_EXPERIENCE_MODE", "sandbox");
    await expect(caller("user", true, null).directory()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mocks.getDb).not.toHaveBeenCalled();
    await expect(
      caller("platform_owner", true, null).directory()
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
    expect(mocks.getDb).toHaveBeenCalledTimes(1);
    vi.stubEnv("NODE_ENV", "production");
    mocks.getDb.mockClear();
    await expect(
      caller("platform_owner", true, null).directory()
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
});
