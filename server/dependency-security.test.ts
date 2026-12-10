import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
// Test the transitive implementation Express actually uses, not a separate copy.
const expressRequire = createRequire(require.resolve("express"));
const proxyaddr = expressRequire("proxy-addr");

describe("patched Express proxy trust", () => {
  it("does not trust arbitrary IPv4 peers through a short mapped IPv6 prefix", () => {
    const request = {
      socket: { remoteAddress: "203.0.113.5" },
      headers: { "x-forwarded-for": "10.0.0.42" },
    };
    expect(proxyaddr(request, proxyaddr.compile("::ffff:10.0.0.0/8")))
      .toBe("203.0.113.5");
  });

  it("retains correctly scoped IPv4 proxy handling", () => {
    const request = {
      socket: { remoteAddress: "10.0.0.5" },
      headers: { "x-forwarded-for": "203.0.113.42" },
    };
    expect(proxyaddr(request, proxyaddr.compile("10.0.0.0/8")))
      .toBe("203.0.113.42");
  });
});
