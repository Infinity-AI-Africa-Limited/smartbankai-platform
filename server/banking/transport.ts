import { createHash, timingSafeEqual } from "node:crypto";
import { jwtVerify } from "jose";
import { domainHash } from "./audit";

export type VerifiedBankWorkload = {
  subject: string;
  tokenIdHash: string;
  certificateThumbprint: string;
  issuer: string;
  audience: string;
  expiresAt: number;
};
/** peerCertificateDER MUST come from a mutually authenticated TLS connection or a verified gateway attestation, never an HTTP header supplied by the caller. */
export async function verifyCertificateBoundWorkload(input: {
  accessToken: string;
  peerCertificateDER: Uint8Array;
  tlsPeerAuthorised: boolean;
  issuerKey: CryptoKey;
  issuer: string;
  audience: string;
  expectedSubject: string;
  requiredScope: string;
}): Promise<VerifiedBankWorkload> {
  if (!input.tlsPeerAuthorised || !input.peerCertificateDER.byteLength)
    throw new Error("An authenticated TLS peer certificate is required");
  const { payload } = await jwtVerify(input.accessToken, input.issuerKey, {
    issuer: input.issuer,
    audience: input.audience,
    algorithms: ["ES256"],
    requiredClaims: ["exp", "iat", "jti", "sub", "cnf"],
    maxTokenAge: "5m",
    clockTolerance: 3,
  });
  if (
    payload.sub !== input.expectedSubject ||
    typeof payload.jti !== "string" ||
    typeof payload.scope !== "string" ||
    !payload.scope.split(" ").includes(input.requiredScope)
  )
    throw new Error("Workload identity or permission rejected");
  const binding = (payload.cnf as { "x5t#S256"?: unknown })?.["x5t#S256"];
  const actual = createHash("sha256")
    .update(input.peerCertificateDER)
    .digest("base64url");
  if (
    typeof binding !== "string" ||
    Buffer.byteLength(binding) !== Buffer.byteLength(actual) ||
    !timingSafeEqual(Buffer.from(binding), Buffer.from(actual))
  )
    throw new Error("OAuth token certificate binding rejected");
  return {
    subject: payload.sub!,
    tokenIdHash: domainHash("SmartBankAI/OAuthTokenId/v1", {
      jti: payload.jti,
      issuer: input.issuer,
    }),
    certificateThumbprint: actual,
    issuer: input.issuer,
    audience: input.audience,
    expiresAt: payload.exp! * 1000,
  };
}
// This verifier is an integration port, not a deployed mTLS termination point.
// No production bank executor is configured. OAuth exchange, PKI, revocation and HSM policy live outside the advisory service.
