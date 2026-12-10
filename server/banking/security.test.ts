import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash, randomUUID, webcrypto } from "node:crypto";
import { generateKeyPair, SignJWT } from "jose";
import {
  canonicalBytes,
  domainHash,
  envelopeDigest,
  makeAudit,
  merkleRoot,
  signCheckpoint,
  verifyAuditChain,
  verifyCheckpoint,
} from "./audit";
import {
  amountToMinor,
  bankingScope,
  credentialEligibility,
  DEFAULT_POLICY,
  experienceMode,
  requireOperations,
  requireSandbox,
  SANDBOX_CREDENTIALS,
} from "./policy";
import { routeIntent, SANDBOX_ACTIVITY } from "./intents";
import { verifyCertificateBoundWorkload } from "./transport";
import { appRouter } from "../routers";
import type { TrpcContext } from "../_core/context";
import type { User } from "../../drizzle/schema";
import { prepareTransferSchema } from "../../shared/banking";
const scope = { tenantId: 4, userId: 10, personId: "person:10" };
const user = (patch: Partial<User> = {}): User => ({
  id: 10,
  openId: "sandbox-user",
  name: "Customer",
  email: null,
  loginMethod: "manus",
  role: "user",
  tenantId: 4,
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  lastSignedIn: new Date(),
  ...patch,
});
afterEach(() => vi.unstubAllEnvs());
describe("canonical evidence primitives", () => {
  it("matches the RFC 8785 ordering and numeric/string serialization profile", () => {
    expect(
      canonicalBytes({
        b: 1e30,
        a: [333333333.33333329, 4.5, "€\n", true, null],
      }).toString()
    ).toBe('{"a":[333333333.3333333,4.5,"€\\n",true,null],"b":1e+30}');
  });
  it("rejects non-finite values, undefined, lone surrogates and non-JSON objects", () => {
    for (const value of [
      NaN,
      Infinity,
      { a: undefined },
      "\ud800",
      "\udc00",
      new Date(),
    ])
      expect(() => canonicalBytes(value)).toThrow();
  });
  it("retains supplementary-plane Unicode without normalisation", () => {
    expect(canonicalBytes("𝄞").toString()).toBe('"𝄞"');
    expect(envelopeDigest({ narration: "é" })).not.toBe(
      envelopeDigest({ narration: "é" })
    );
  });
  it("domain-separates envelopes, commands and audit hashes", () => {
    const x = { a: 1 };
    expect(domainHash("a", x)).not.toBe(domainHash("b", x));
    expect(envelopeDigest(x)).toBe(envelopeDigest({ a: 1 }));
  });
  it("uses RFC 9162 empty, leaf and unbalanced tree hashes", () => {
    const sha = (v: Buffer) => createHash("sha256").update(v).digest();
    const a = Buffer.from("a"),
      b = Buffer.from("b"),
      c = Buffer.from("c");
    const leaf = (v: Buffer) => sha(Buffer.concat([Buffer.from([0]), v]));
    const node = (l: Buffer, r: Buffer) =>
      sha(Buffer.concat([Buffer.from([1]), l, r]));
    expect(merkleRoot([])).toEqual(sha(Buffer.alloc(0)));
    expect(merkleRoot([a])).toEqual(leaf(a));
    expect(merkleRoot([a, b, c])).toEqual(
      node(node(leaf(a), leaf(b)), leaf(c))
    );
  });
  it("detects alteration, reorder, gaps and mixed streams", () => {
    const a = makeAudit(
      scope,
      "case-1",
      {
        id: randomUUID(),
        type: "review",
        actor: scope.personId,
        at: Date.now(),
        details: {},
      },
      1,
      null
    );
    const b = makeAudit(
      scope,
      "case-1",
      {
        id: randomUUID(),
        type: "approve",
        actor: scope.personId,
        at: Date.now(),
        details: {},
      },
      2,
      a.eventHash
    );
    expect(verifyAuditChain([a, b]).valid).toBe(true);
    expect(verifyAuditChain([b, a]).valid).toBe(false);
    expect(verifyAuditChain([b]).valid).toBe(false);
    expect(verifyAuditChain([a, { ...b, caseId: "different" }]).valid).toBe(
      false
    );
    expect(
      verifyAuditChain([
        {
          ...a,
          canonicalEvent: a.canonicalEvent.replace('"review"', '"execute"'),
        },
      ]).valid
    ).toBe(false);
  });
  it("signs standard ES256 JWS input via an external signer and verifies purpose/key", async () => {
    const keys = await generateKeyPair("ES256");
    const payload = { profile: "checkpoint-v1", size: "3", root: "example" };
    const jws = await signCheckpoint(payload, {
      kid: "hsm-test-only",
      signES256: async bytes =>
        new Uint8Array(
          await webcrypto.subtle.sign(
            { name: "ECDSA", hash: "SHA-256" },
            keys.privateKey as CryptoKey,
            bytes
          )
        ),
    });
    expect(
      await verifyCheckpoint(jws, keys.publicKey, "hsm-test-only")
    ).toEqual(payload);
    await expect(
      verifyCheckpoint(jws, keys.publicKey, "wrong-key")
    ).rejects.toThrow();
    const other = await generateKeyPair("ES256");
    await expect(
      verifyCheckpoint(jws, other.publicKey, "hsm-test-only")
    ).rejects.toThrow();
  });
  it("rejects non-JOSE/DER-sized HSM signature results", async () => {
    await expect(
      signCheckpoint(
        { size: "1" },
        { kid: "test", signES256: async () => new Uint8Array(72) }
      )
    ).rejects.toThrow("64-byte");
  });
});
describe("policy and bounded intent", () => {
  it("converts decimals exactly and rejects fractional kobo/negative/zero input", () => {
    expect(String(amountToMinor("25000.01"))).toBe("2500001");
    for (const amount of ["0", "-25", "1.001", "1e3", "NaN"])
      expect(() => amountToMinor(amount)).toThrow();
  });
  it("never enables simulator adapters in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SMARTBANK_EXPERIENCE_MODE", "sandbox");
    expect(experienceMode()).toBe("disconnected");
    expect(() => requireSandbox()).toThrow("not connected");
  });
  it("derives scope from the authenticated principal, rejects inactive/unlinked profiles", () => {
    expect(bankingScope(user())).toEqual(scope);
    expect(() => bankingScope(user({ isActive: false }))).toThrow("inactive");
    expect(() => bankingScope(user({ tenantId: null }))).toThrow("bank-linked");
  });
  it("rejects customer operations access and scopes bank analysts", () => {
    expect(() => requireOperations(user())).toThrow("operations");
    expect(requireOperations(user({ role: "analyst" }))).toEqual(scope);
  });
  it("requires active enrolled credentials and transaction binding", () => {
    expect(
      credentialEligibility(SANDBOX_CREDENTIALS[2], DEFAULT_POLICY).allowed
    ).toBe(false);
    expect(
      credentialEligibility(
        { ...SANDBOX_CREDENTIALS[0], active: false },
        DEFAULT_POLICY
      ).allowed
    ).toBe(false);
    expect(
      credentialEligibility(SANDBOX_CREDENTIALS[1], DEFAULT_POLICY).allowed
    ).toBe(true);
  });
  it("asks which Ada rather than guessing a beneficiary", () => {
    const r = routeIntent("Send ₦25,000 to Ada for rent");
    expect(r.advisoryOnly).toBe(true);
    expect(r.transfer?.candidates).toHaveLength(2);
    expect(r.transfer?.amount).toBe("25000");
    expect(r.transfer?.narration).toBe("rent");
  });
  it("does not silently schedule a transfer", () => {
    const r = routeIntent("Send ₦25,000 to Ada for rent on Friday");
    expect(r.transfer?.unsupportedTiming).toBe(true);
    expect(r.message).toContain("not scheduled");
  });
  it("uses no guessed recipient when none is enrolled", () => {
    expect(
      routeIntent("Send 25000 to Unknown Person").transfer?.candidates
    ).toHaveLength(0);
  });
  it("derives spending evidence from the labelled statement rows", () => {
    const r = routeIntent("Explain my spending");
    expect(r.card?.type).toBe("spending");
    expect(r.card?.evidence).toHaveLength(
      SANDBOX_ACTIVITY.filter(a => a.direction === "debit").length
    );
    expect(r.card?.limitations).toContain("sandbox");
  });
  it("does not claim credit approval or fraud certainty", () => {
    expect(routeIntent("Can I afford a loan?").card?.summary).toContain(
      "not a loan offer"
    );
    expect(routeIntent("Is this charge suspicious?").card?.summary).toContain(
      "does not establish fraud"
    );
  });
  it("rejects client-supplied authority fields", () => {
    const parsed = prepareTransferSchema.safeParse({
      sourceAccountId: "everyday",
      beneficiaryId: "ada-obi",
      amount: "25",
      narration: "",
      idempotencyKey: randomUUID(),
      tenantId: 99,
    });
    expect(parsed.success).toBe(false);
  });
  it("rejects unauthenticated banking procedures", async () => {
    const caller = appRouter.createCaller({
      user: null,
      req: {},
      res: {},
    } as TrpcContext);
    await expect(caller.banking.bootstrap()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
  it("rejects customer evidence access at the API layer", async () => {
    const caller = appRouter.createCaller({
      user: user(),
      req: {},
      res: {},
    } as TrpcContext);
    await expect(caller.banking.operationsCases()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
describe("certificate-bound workload integration port", () => {
  async function tokenFixture() {
    const keys = await generateKeyPair("ES256");
    const cert = Buffer.from("test DER fixture, not a real certificate");
    const thumbprint = createHash("sha256").update(cert).digest("base64url");
    const token = await new SignJWT({
      cnf: { "x5t#S256": thumbprint },
      scope: "payments.execute",
    })
      .setProtectedHeader({ alg: "ES256" })
      .setIssuer("https://issuer.bank.test")
      .setAudience("bank-core-gateway")
      .setSubject("execution-service")
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime("2m")
      .sign(keys.privateKey);
    return {
      accessToken: token,
      peerCertificateDER: cert,
      tlsPeerAuthorised: true,
      issuerKey: keys.publicKey,
      issuer: "https://issuer.bank.test",
      audience: "bank-core-gateway",
      expectedSubject: "execution-service",
      requiredScope: "payments.execute",
    };
  }
  it("accepts a verified, scoped token only when bound to the authenticated TLS peer", async () => {
    const f = await tokenFixture();
    const r = await verifyCertificateBoundWorkload(f);
    expect(r.subject).toBe("execution-service");
    expect(r).not.toHaveProperty("accessToken");
    expect(r.tokenIdHash).toHaveLength(43);
  });
  it("rejects a token replayed with a different certificate", async () => {
    const f = await tokenFixture();
    await expect(
      verifyCertificateBoundWorkload({
        ...f,
        peerCertificateDER: Buffer.from("other cert"),
      })
    ).rejects.toThrow("binding");
  });
  it("rejects a forwarded certificate without verified TLS identity", async () => {
    const f = await tokenFixture();
    await expect(
      verifyCertificateBoundWorkload({ ...f, tlsPeerAuthorised: false })
    ).rejects.toThrow("authenticated TLS");
  });
  it("rejects the AI workload and wrong execution audience/scope", async () => {
    const f = await tokenFixture();
    await expect(
      verifyCertificateBoundWorkload({
        ...f,
        expectedSubject: "ai-orchestrator",
      })
    ).rejects.toThrow("identity");
    await expect(
      verifyCertificateBoundWorkload({ ...f, audience: "another-audience" })
    ).rejects.toThrow();
    await expect(
      verifyCertificateBoundWorkload({
        ...f,
        requiredScope: "payments.reverse",
      })
    ).rejects.toThrow("permission");
  });
});

describe("ambiguous instruction guardrails", () => {
  it("does not convert dollars or a negative amount into a Naira proposal", () => {
    expect(routeIntent("Send $25 to Ada").transfer).toBeUndefined();
    expect(routeIntent("Send -25 to Ada").transfer).toBeUndefined();
  });
  it("does not treat a request to cancel as a new transfer", () => {
    expect(routeIntent("Do not send 25000 to Ada").transfer).toBeUndefined();
    expect(routeIntent("Cancel my transfer").transfer).toBeUndefined();
  });
  it("requires explicit timing clarification for calendar dates", () => {
    expect(
      routeIntent("Send 25000 to Ada on 15 December").transfer
        ?.unsupportedTiming
    ).toBe(true);
  });
});
