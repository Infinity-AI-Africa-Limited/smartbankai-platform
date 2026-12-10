import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, useEffect, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import {
  customerReadErrorMessage,
  type CustomerReadKind,
} from "../../shared/customer-availability";
import {
  ConnectionNotice,
  type ConnectionNoticeProps,
} from "../../client/src/components/banking/ConnectionNotice";
import { useBrowserOnline } from "../../client/src/hooks/useBrowserOnline";

vi.mock("react", async importOriginal => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: vi.fn(actual.useState),
    useEffect: vi.fn(actual.useEffect),
  };
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  const actual = await vi.importActual<typeof import("react")>("react");
  vi.mocked(useState).mockImplementation(actual.useState);
  vi.mocked(useEffect).mockImplementation(actual.useEffect);
});

const kinds: CustomerReadKind[] = ["workspace", "cases", "review", "assistant"];
const failures: Record<CustomerReadKind, string> = {
  workspace: "We could not load your banking workspace.",
  cases: "We could not load your cases.",
  review: "We could not load this review.",
  assistant: "We could not load the assistant response.",
};

describe("customer read-error copy", () => {
  it.each(kinds)("gives a friendly read-only failure for %s", kind => {
    const message = customerReadErrorMessage(kind, true);
    expect(message).toContain(failures[kind]);
    expect(message).toContain("Refresh");
    expect(message).toContain(
      "Being online does not confirm a bank connection."
    );
    expect(message).toContain(
      "No payments are queued or automatically retried."
    );
    expect(message).not.toMatch(/not configured|try (?:the )?payment again/i);
  });

  it.each(kinds)(
    "explains offline samples and read-only refresh for %s",
    kind => {
      const message = customerReadErrorMessage(kind, false);
      expect(message).toContain(failures[kind]);
      expect(message).toContain("You're offline.");
      expect(message).toContain("Samples already loaded remain browsable.");
      expect(message).toContain(
        "Reconnect to the internet, then refresh read-only status."
      );
      expect(message).toContain(
        "No payments are queued or automatically retried."
      );
      expect(message).not.toContain("not configured");
    }
  );

  it.each(
    kinds.flatMap(kind => [true, false].map(online => ({ kind, online })))
  )(
    "identifies session problems for $kind, online=$online",
    ({ kind, online }) => {
      const message = customerReadErrorMessage(kind, online, "UNAUTHORIZED");
      expect(message).toContain(failures[kind]);
      expect(message).toContain("Your session may have expired.");
      expect(message).toContain("Sign in again");
      expect(message).not.toMatch(/integration|not configured|You're offline/);
    }
  );

  it.each(
    kinds.flatMap(kind => [true, false].map(online => ({ kind, online })))
  )(
    "identifies access problems for $kind, online=$online",
    ({ kind, online }) => {
      const message = customerReadErrorMessage(kind, online, "FORBIDDEN");
      expect(message).toContain(failures[kind]);
      expect(message).toContain("does not have access");
      expect(message).toContain("signed in with the right account");
      expect(message).not.toMatch(/integration|not configured|You're offline/);
    }
  );

  it.each([undefined, "UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND"])(
    "never implies a known outcome or recommends resending a review (%s)",
    code => {
      for (const online of [true, false]) {
        const message = customerReadErrorMessage("review", online, code);
        expect(message).toContain("The existing payment outcome is not known.");
        expect(message).toContain("Never resend the payment");
        expect(message).toContain(
          "refresh read-only status to check the existing case."
        );
        expect(message).not.toMatch(
          /nothing (?:was )?sent|payment failed|payment succeeded/i
        );
      }
    }
  );

  it.each(kinds)("ignores raw data and unknown codes for %s", kind => {
    const rawCodes = [
      "INTERNAL_SERVER_ERROR",
      "TIMEOUT",
      "https://private-ml.invalid/advice?token=secret-value",
      "password=bank-secret account=0123456789 BVN=12345678901",
      "<script>privateCredential()</script>",
      "unauthorized",
      "FORBIDDEN secret-value",
    ];
    for (const online of [true, false]) {
      for (const code of rawCodes) {
        const message = customerReadErrorMessage(kind, online, code);
        expect(message).toBe(customerReadErrorMessage(kind, online));
        expect(message).not.toContain(code);
        expect(message).not.toMatch(
          /https?:\/\/|secret-value|bank-secret|0123456789|12345678901|<script>/
        );
      }
    }
  });
});

const disconnectedIntegration = {
  accounts: false,
  coreBanking: false,
  mlAdvice: false,
};
function notice(overrides: Partial<ConnectionNoticeProps> = {}) {
  return renderToStaticMarkup(
    createElement(
      Router,
      { ssrPath: "/banking", children: null },
      createElement(ConnectionNotice, {
        integration: disconnectedIntegration,
        mode: "sandbox",
        online: true,
        prefix: "/banking",
        ...overrides,
      })
    )
  );
}

describe("connection notice", () => {
  it("labels an expected disconnected state with polite status, not an alert", () => {
    const html = notice();
    expect(html).toContain('class="sb-connection-notice"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-atomic="true"');
    const labelledBy = html.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(labelledBy).toBeTruthy();
    expect(html).toContain(
      `<h2 id="${labelledBy}">Live bank and ML services are unavailable</h2>`
    );
    expect(html).not.toContain('role="alert"');
    expect(html.match(/class="sb-connection-card"/g)).toHaveLength(2);
    expect(html).toContain("Live bank connection");
    expect(html).toContain("Live ML advice");
    expect(html).toContain("not live bank data or live ML advice");
    expect(html).toContain("No real money moves.");
    expect(html).toContain("bank integration is not configured");
    expect(html).toContain("ML integration is not configured");
    expect(html).not.toContain("Connect your bank to begin");
  });

  it.each(["sandbox", "disconnected", undefined] as const)(
    "offline title overrides mode %s and preserves safe sample browsing",
    mode => {
      const html = notice({ mode, online: false });
      expect(html).toMatch(/<h2[^>]*>You(?:&#x27;|&#39;|')re offline<\/h2>/);
      expect(html).toContain("Samples already loaded remain browsable.");
      expect(html).toContain(
        "Reconnect to the internet, then refresh read-only status."
      );
      expect(html).toContain(
        "No payments are queued or automatically retried."
      );
      expect(html).toContain("does not reconnect a bank or resend a payment.");
      expect(html).not.toContain("<button");
    }
  );

  it("does not equate configured integrations or browser online with live availability", () => {
    const html = notice({
      integration: { accounts: true, coreBanking: true, mlAdvice: true },
    });
    expect(html).toContain("Live service status is not verified");
    expect(html).toContain(
      "bank integration is configured, but live availability is not verified"
    );
    expect(html).toContain(
      "ML advice integration is configured, but live availability is not verified"
    );
    expect(html).toContain("Being online does not confirm a bank connection.");
    expect(html).not.toMatch(/bank is online|ML is online|not configured/);
  });

  it("does not infer missing integration data is disconnected or available", () => {
    const html = notice({ integration: undefined, mode: undefined });
    expect(html).toContain("Live service status is not verified");
    expect(html).toContain("bank integration status is not verified");
    expect(html).toContain("ML advice integration status is not verified");
    expect(html).not.toContain("not configured");
  });

  it("respects disconnected mode even if account flags are supplied", () => {
    const html = notice({
      mode: "disconnected",
      integration: { accounts: true, coreBanking: true, mlAdvice: false },
    });
    expect(html).toContain("bank integration is not configured");
    expect(html).not.toContain("bank integration is configured");
  });

  it.each([
    { accounts: false, coreBanking: true, mlAdvice: true },
    { accounts: true, coreBanking: false, mlAdvice: true },
    { accounts: true, coreBanking: true, mlAdvice: false },
  ])(
    "reports partial unavailability without claiming live health: %o",
    integration => {
      const html = notice({ integration });
      expect(html).toContain("Some live services are unavailable");
      expect(html).toContain(
        "Being online does not confirm a bank connection."
      );
    }
  );

  it.each([
    ["/banking", "/banking/help"],
    ["/app", "/app/help"],
    ["/app/", "/app/help"],
    ["https://private.invalid/token?secret=value", "/banking/help"],
    ["//private.invalid", "/banking/help"],
    ["javascript:privateCredential()", "/banking/help"],
  ])(
    "only links to existing internal help for prefix %s",
    (prefix, expected) => {
      const html = notice({ prefix });
      expect(html).toContain(`href="${expected}"`);
      expect(html.match(/href=/g)).toHaveLength(1);
      expect(
        html.replaceAll('xmlns="http://www.w3.org/2000/svg"', "")
      ).not.toMatch(
        /https?:\/\/|private\.invalid|secret=value|javascript:|support@|tel:|mailto:/
      );
    }
  );
});

describe("passive browser connectivity hook", () => {
  let effect: (() => void | (() => void)) | undefined;
  let initialOnline: boolean | undefined;
  let setOnline: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    effect = undefined;
    initialOnline = undefined;
    setOnline = vi.fn();
    vi.mocked(useState).mockImplementation(((
      initial: boolean | (() => boolean)
    ) => {
      initialOnline = typeof initial === "function" ? initial() : initial;
      return [initialOnline, setOnline];
    }) as unknown as typeof useState);
    vi.mocked(useEffect).mockImplementation(callback => {
      effect = callback;
    });
  });

  it("defaults to true without navigator and does not require a browser", () => {
    vi.stubGlobal("navigator", undefined);
    vi.stubGlobal("window", undefined);
    expect(useBrowserOnline()).toBe(true);
    expect(initialOnline).toBe(true);
    expect(effect?.()).toBeUndefined();
    expect(setOnline).not.toHaveBeenCalled();
  });

  it.each([true, false])("initially respects navigator.onLine=%s", online => {
    vi.stubGlobal("navigator", { onLine: online });
    expect(useBrowserOnline()).toBe(online);
  });

  it("listens only for online/offline, updates presentation and cleans up both listeners", () => {
    const target = new EventTarget();
    const add = vi.spyOn(target, "addEventListener");
    const remove = vi.spyOn(target, "removeEventListener");
    const fetch = vi.fn();
    const storage = { getItem: vi.fn(), setItem: vi.fn() };
    const navigator = { onLine: true, serviceWorker: { register: vi.fn() } };
    vi.stubGlobal("window", target);
    vi.stubGlobal("navigator", navigator);
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("sessionStorage", storage);
    expect(useBrowserOnline()).toBe(true);
    navigator.onLine = false;
    const cleanup = effect?.();
    expect(typeof cleanup).toBe("function");
    expect(setOnline).toHaveBeenLastCalledWith(false);
    expect(add.mock.calls.map(call => call[0])).toEqual(["online", "offline"]);
    target.dispatchEvent(new Event("online"));
    expect(setOnline).toHaveBeenLastCalledWith(true);
    target.dispatchEvent(new Event("offline"));
    expect(setOnline).toHaveBeenLastCalledWith(false);
    if (typeof cleanup === "function") cleanup();
    expect(remove.mock.calls).toEqual(add.mock.calls);
    setOnline.mockClear();
    target.dispatchEvent(new Event("online"));
    target.dispatchEvent(new Event("offline"));
    expect(setOnline).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(navigator.serviceWorker.register).not.toHaveBeenCalled();
  });
});
