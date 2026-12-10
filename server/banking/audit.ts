import canonicalize from "canonicalize";
import { createHash } from "node:crypto";
import { compactVerify } from "jose";
import type { BankingScope, CaseEvent } from "../../shared/banking";

export const AUDIT_PROFILE = "smartbank.workflow-evidence.v1";
export function canonicalBytes(value: unknown): Buffer {
  // Inputs are validated objects, never arbitrary JSON strings. Reject lossy JSON values.
  function validate(v: unknown): void {
    if (typeof v === "number" && !Number.isFinite(v))
      throw new Error("Non-finite audit number");
    if (
      typeof v === "string" &&
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(
        v
      )
    )
      throw new Error("Invalid Unicode");
    if (
      v === undefined ||
      typeof v === "bigint" ||
      typeof v === "function" ||
      typeof v === "symbol"
    )
      throw new Error("Unsupported audit value");
    if (v && typeof v === "object") {
      if (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype)
        throw new Error("Audit objects must be plain JSON");
      for (const [key, item] of Object.entries(v)) {
        validate(key);
        validate(item);
      }
    }
  }
  validate(value);
  const result = canonicalize(value);
  if (result === undefined) throw new Error("Invalid canonical audit input");
  return Buffer.from(result, "utf8");
}
export function domainHash(domain: string, value: unknown): string {
  return createHash("sha256")
    .update(Buffer.from(domain, "ascii"))
    .update(Buffer.from([0]))
    .update(canonicalBytes(value))
    .digest("base64url");
}
export function envelopeDigest(value: unknown): string {
  return domainHash("SmartBankAI/TransactionEnvelope/v1", value);
}
export type StoredAudit = {
  canonicalEvent: string;
  eventHash: string;
  sequence: number;
  caseId: string;
};
export function makeAudit(
  scope: BankingScope,
  caseId: string,
  event: CaseEvent,
  sequence: number,
  previous: string | null
): StoredAudit {
  const timestamp = new Date(event.at)
    .toISOString()
    .replace(/\.(\d{3})Z$/, ".$1000Z");
  const payload = {
    schema: "smartbank.audit-event.v1",
    bank_id: `bank:${scope.tenantId}`,
    tenant_id: String(scope.tenantId),
    region_id: "platform",
    producer_id: "approval-service",
    stream_id: caseId,
    epoch: "case-v1",
    sequence: String(sequence),
    previous_event_hash: previous,
    event_id: event.id,
    event_type: event.type,
    occurred_at: timestamp,
    persisted_at: timestamp,
    clock_status: "application-clock",
    policy_ref: "personal-payment-signing:1",
    correlation: { case_id: caseId },
    details: { actor_ref: event.actor, ...event.details },
  };
  return {
    canonicalEvent: canonicalBytes(payload).toString("utf8"),
    eventHash: domainHash("SmartBankAI/AuditEvent/v1", payload),
    sequence,
    caseId,
  };
}
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest();
export function merkleRoot(entries: readonly Buffer[]): Buffer {
  if (!entries.length) return sha(Buffer.alloc(0));
  if (entries.length === 1)
    return sha(Buffer.concat([Buffer.from([0]), entries[0]]));
  let k = 1;
  while (k * 2 < entries.length) k *= 2;
  return sha(
    Buffer.concat([
      Buffer.from([1]),
      merkleRoot(entries.slice(0, k)),
      merkleRoot(entries.slice(k)),
    ])
  );
}
export function verifyAuditChain(events: readonly StoredAudit[]): {
  valid: boolean;
  rootHash: string;
  size: string;
} {
  let previous: string | null = null;
  let caseId: string | undefined;
  for (let i = 0; i < events.length; i++) {
    const entry = events[i];
    try {
      const payload = JSON.parse(entry.canonicalEvent);
      if (
        canonicalBytes(payload).toString("utf8") !== entry.canonicalEvent ||
        payload.sequence !== String(i + 1) ||
        entry.sequence !== i + 1 ||
        payload.previous_event_hash !== previous ||
        domainHash("SmartBankAI/AuditEvent/v1", payload) !== entry.eventHash ||
        payload.stream_id !== entry.caseId ||
        (caseId && entry.caseId !== caseId)
      )
        return { valid: false, rootHash: "", size: String(events.length) };
      previous = entry.eventHash;
      caseId = entry.caseId;
    } catch {
      return { valid: false, rootHash: "", size: String(events.length) };
    }
  }
  return {
    valid: true,
    rootHash: merkleRoot(
      events.map(e => Buffer.from(e.canonicalEvent, "utf8"))
    ).toString("base64url"),
    size: String(events.length),
  };
}
export type CheckpointSigner = {
  kid: string;
  signES256: (standardJwsSigningInput: Uint8Array) => Promise<Uint8Array>;
};
/** Bank HSM adapter supplies JOSE R||S output; no application private-key fallback. */
export async function signCheckpoint(
  payload: Record<string, unknown>,
  signer: CheckpointSigner
): Promise<string> {
  const header = canonicalBytes({
    alg: "ES256",
    kid: signer.kid,
    typ: "smartbank-audit-checkpoint+jws",
  }).toString("base64url");
  const encoded = canonicalBytes(payload).toString("base64url");
  const signature = await signer.signES256(
    Buffer.from(`${header}.${encoded}`, "ascii")
  );
  if (signature.byteLength !== 64)
    throw new Error("HSM adapter must return a 64-byte JOSE ES256 signature");
  return `${header}.${encoded}.${Buffer.from(signature).toString("base64url")}`;
}
export async function verifyCheckpoint(
  jws: string,
  key: CryptoKey | Uint8Array,
  expectedKid: string
) {
  const result = await compactVerify(jws, key, { algorithms: ["ES256"] });
  if (
    result.protectedHeader.kid !== expectedKid ||
    result.protectedHeader.typ !== "smartbank-audit-checkpoint+jws"
  )
    throw new Error("Untrusted checkpoint purpose or key");
  const bytes = Buffer.from(result.payload);
  const payload = JSON.parse(bytes.toString("utf8"));
  if (!canonicalBytes(payload).equals(bytes))
    throw new Error("Non-canonical checkpoint");
  return payload;
}
