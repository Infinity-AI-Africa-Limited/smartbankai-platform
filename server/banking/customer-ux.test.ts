import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, {
  Children,
  createElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type EffectCallback,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AskComposer,
  ErrorNotice,
  TransferForm,
  type Bootstrap,
} from "../../client/src/components/banking/TaskCards";
import { ConnectionNotice } from "../../client/src/components/banking/ConnectionNotice";
import { BankShell } from "../../client/src/components/banking/BankShell";
import CustomerBanking from "../../client/src/pages/CustomerBanking";
import type { Beneficiary, IntentResult } from "../../shared/banking";

const mocks = vi.hoisted(() => ({
  online: true,
  user: { id: 17 } as { id: number } | null,
  bootstrap: {
    data: undefined as { notice: string } | undefined,
    error: null as object | null,
  },
  bootstrapHook: vi.fn(),
  intent: {
    isPending: false,
    error: null as { message: string; data?: { code: string } } | null,
    mutate: vi.fn(),
  },
  prepare: {
    isPending: false,
    error: null as { data?: { code: string } } | null,
    mutate: vi.fn(),
  },
  intentHook: vi.fn(),
  prepareHook: vi.fn(),
}));

vi.mock("react", async importOriginal => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: vi.fn(actual.useState),
    useRef: vi.fn(actual.useRef),
    useEffect: vi.fn(actual.useEffect),
    useId: vi.fn(actual.useId),
  };
});

vi.mock("@/lib/trpc", () => ({
  trpc: {
    banking: {
      bootstrap: { useQuery: mocks.bootstrapHook },
      intent: { useMutation: mocks.intentHook },
      prepare: { useMutation: mocks.prepareHook },
    },
  },
}));

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user }),
}));

vi.mock("@/hooks/useBrowserOnline", () => ({
  useBrowserOnline: () => mocks.online,
}));

// Test disclosure markup and hrefs without Wouter's browser-location hooks.
vi.mock("wouter", () => ({
  Link: (props: ComponentProps<"a">) => createElement("a", props),
}));

beforeEach(() => {
  // Node Vitest transforms the product's JSX with the classic React runtime.
  vi.stubGlobal("React", React);
  mocks.online = true;
  mocks.user = { id: 17 };
  mocks.bootstrap.data = undefined;
  mocks.bootstrap.error = null;
  mocks.bootstrapHook.mockReset().mockReturnValue(mocks.bootstrap);
  mocks.intent.isPending = false;
  mocks.intent.error = null;
  mocks.prepare.isPending = false;
  mocks.prepare.error = null;
  mocks.intent.mutate.mockReset();
  mocks.prepare.mutate.mockReset();
  mocks.intentHook.mockReset().mockReturnValue(mocks.intent);
  mocks.prepareHook.mockReset().mockReturnValue(mocks.prepare);
});

async function restoreReactHooks() {
  const actual = await vi.importActual<typeof import("react")>("react");
  vi.mocked(useState).mockImplementation(actual.useState);
  vi.mocked(useRef).mockImplementation(actual.useRef);
  vi.mocked(useEffect).mockImplementation(actual.useEffect);
  vi.mocked(useId).mockImplementation(actual.useId);
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await restoreReactHooks();
});

type ElementProps = { children?: ReactNode } & Record<string, unknown>;
type Element = ReactElement<ElementProps>;

/** Inspect returned React elements, not component source or a reimplemented view. */
function elements(root: ReactNode): Element[] {
  return Children.toArray(root).flatMap(child =>
    isValidElement<ElementProps>(child)
      ? [child, ...elements(child.props.children)]
      : []
  );
}

function one(root: ReactNode, predicate: (node: Element) => boolean): Element {
  const matches = elements(root).filter(predicate);
  expect(matches).toHaveLength(1);
  return matches[0]!;
}

function text(root: ReactNode): string {
  return Children.toArray(root)
    .map(child =>
      isValidElement<ElementProps>(child)
        ? text(child.props.children)
        : String(child)
    )
    .join("");
}

function button(root: ReactNode, label: string) {
  return one(
    root,
    node => node.type === "button" && text(node).trim() === label
  );
}

function field(root: ReactNode, label = "Ask SmartBank") {
  return one(
    root,
    node => node.type === "textarea" && node.props["aria-label"] === label
  );
}

function form(root: ReactNode) {
  return one(root, node => node.type === "form");
}

function invoke(node: Element, name: string, ...args: unknown[]) {
  const callback = node.props[name];
  expect(typeof callback).toBe("function");
  (callback as (...values: unknown[]) => void)(...args);
}

function submit(root: ReactNode) {
  const preventDefault = vi.fn();
  invoke(form(root), "onSubmit", { preventDefault });
  expect(preventDefault).toHaveBeenCalledTimes(1);
}

/** Single-instance state/ref/effect lifecycle, following customer-theme.test.ts. */
function mount<T>(component: () => T) {
  const states: unknown[] = [];
  const refs: { current: unknown }[] = [];
  const effects: {
    callback: EffectCallback;
    deps?: readonly unknown[];
    committed?: readonly unknown[];
    ran: boolean;
    cleanup?: () => void;
  }[] = [];
  let stateIndex = 0;
  let refIndex = 0;
  let effectIndex = 0;

  vi.mocked(useState).mockImplementation(((initial: unknown) => {
    const index = stateIndex++;
    if (index === states.length)
      states.push(typeof initial === "function" ? initial() : initial);
    return [
      states[index],
      (next: unknown) => {
        states[index] = typeof next === "function" ? next(states[index]) : next;
      },
    ];
  }) as typeof useState);
  vi.mocked(useRef).mockImplementation(((initial: unknown) => {
    const index = refIndex++;
    refs[index] ??= { current: initial };
    return refs[index];
  }) as typeof useRef);
  vi.mocked(useId).mockReturnValue("customer-ux-caption");
  vi.mocked(useEffect).mockImplementation((callback, deps) => {
    const index = effectIndex++;
    const previous = effects[index];
    effects[index] = {
      callback,
      deps,
      ran: previous?.ran ?? false,
      committed: previous?.committed,
      cleanup: previous?.cleanup,
    };
  });

  return {
    refs,
    render() {
      stateIndex = refIndex = effectIndex = 0;
      return component();
    },
    commit() {
      for (const effect of effects) {
        if (
          effect.ran &&
          effect.deps &&
          effect.committed &&
          effect.deps.length === effect.committed.length &&
          effect.deps.every((value, index) =>
            Object.is(value, effect.committed?.[index])
          )
        )
          continue;
        effect.cleanup?.();
        const cleanup = effect.callback();
        effect.cleanup = typeof cleanup === "function" ? cleanup : undefined;
        effect.committed = effect.deps;
        effect.ran = true;
      }
    },
    unmount() {
      for (const effect of effects) effect.cleanup?.();
    },
  };
}

const answer: IntentResult = {
  intent: "insight",
  message: "Here is a sample explanation.",
  advisoryOnly: true,
};

const suggestions = [
  "Send ₦25,000 to Ada",
  "Explain my spending",
  "Bills due this week",
];

describe("customer workspace principal boundary", () => {
  it("preserves the shell above keyed content when logout clears and restores the cached user", () => {
    // A failed logout can clear auth.me before its refetch finds the same user.
    // React must reconcile the same unkeyed shell throughout, never its keyed child.
    const principals = [{ id: 17 }, null, { id: 17 }, { id: 24 }];
    let workspaceType: Element["type"] | undefined;
    for (const user of principals) {
      mocks.user = user;
      const shell = CustomerBanking() as Element;
      expect(shell.type).toBe(BankShell);
      expect(shell.key).toBeNull();
      const workspace = Children.only(shell.props.children) as Element;
      expect(typeof workspace.type).toBe("function");
      expect(workspace.type).not.toBe(BankShell);
      workspaceType ??= workspace.type;
      expect(workspace.type).toBe(workspaceType);
      expect(workspace.key).toBe(String(user?.id ?? "signed-out"));
      expect(workspace.props.bootstrap).toBe(mocks.bootstrap);
      expect(mocks.bootstrapHook).toHaveBeenLastCalledWith(undefined, {
        enabled: !!user,
        retry: false,
        refetchOnReconnect: false,
      });
    }
  });

  it("keeps the bootstrap notice and read-error fallback on the stable shell", () => {
    mocks.bootstrap.data = { notice: "Sample workspace" };
    expect(CustomerBanking().props.notice).toBe("Sample workspace");
    mocks.bootstrap.data = undefined;
    mocks.bootstrap.error = {};
    expect(CustomerBanking().props.notice).toBe(
      "Workspace status unavailable · refresh to check; live bank status is unverified."
    );
    mocks.bootstrap.error = null;
    expect(CustomerBanking().props.notice).toBeUndefined();
  });
});

describe("customer AskComposer callbacks", () => {
  it.each(suggestions)(
    "fills the editable draft from %s and waits for explicit submission",
    suggestion => {
      const onResult = vi.fn();
      const focus = vi.fn();
      const composer = mount(() => AskComposer({ onResult }));
      let tree = composer.render();
      composer.refs[0]!.current = { focus };
      expect(button(tree, suggestion).props.type).toBe("button");
      invoke(button(tree, suggestion), "onClick");
      tree = composer.render();
      expect(field(tree).props.value).toBe(suggestion);
      expect(focus).toHaveBeenCalledTimes(1);
      expect(mocks.intent.mutate).not.toHaveBeenCalled();
      expect(onResult).not.toHaveBeenCalled();
      submit(tree);
      expect(mocks.intent.mutate).toHaveBeenCalledExactlyOnceWith(
        { message: suggestion },
        { onSuccess: expect.any(Function) }
      );
      expect(onResult).not.toHaveBeenCalled();
      expect(mocks.intentHook).toHaveBeenCalledWith({
        networkMode: "always",
        retry: false,
      });
    }
  );

  it("keeps typing local, trims only the request, and clears only after success", () => {
    const onResult = vi.fn();
    const composer = mount(() => AskComposer({ onResult }));
    invoke(field(composer.render()), "onChange", {
      target: { value: "  Explain my spending  " },
    });
    let tree = composer.render();
    expect(field(tree).props.value).toBe("  Explain my spending  ");
    expect(mocks.intent.mutate).not.toHaveBeenCalled();
    submit(tree);
    expect(mocks.intent.mutate.mock.calls[0]![0]).toEqual({
      message: "Explain my spending",
    });
    expect(field(composer.render()).props.value).toBe(
      "  Explain my spending  "
    );
    const callbacks = mocks.intent.mutate.mock.calls[0]![1] as {
      onSuccess: (result: IntentResult) => void;
    };
    callbacks.onSuccess(answer);
    tree = composer.render();
    expect(onResult).toHaveBeenCalledExactlyOnceWith(
      answer,
      "  Explain my spending  "
    );
    expect(field(tree).props.value).toBe("");
    expect(mocks.prepare.mutate).not.toHaveBeenCalled();
  });

  it("bounds an initial draft to 500 characters and exposes the native typing limit", () => {
    const initial = "a".repeat(501);
    const composer = mount(() => AskComposer({ initial, onResult: vi.fn() }));
    const tree = composer.render();
    expect(field(tree).props.value).toBe("a".repeat(500));
    expect(field(tree).props.maxLength).toBe(500);
    expect(mocks.intent.mutate).not.toHaveBeenCalled();
    submit(tree);
    expect(mocks.intent.mutate.mock.calls[0]![0]).toEqual({
      message: "a".repeat(500),
    });
  });

  it.each([
    { key: "Enter", shiftKey: false, isComposing: true },
    { key: "Enter", shiftKey: true, isComposing: false },
    { key: "a", shiftKey: false, isComposing: false },
  ])("does not submit keyboard input %j", event => {
    const composer = mount(() =>
      AskComposer({ initial: "Explain my spending", onResult: vi.fn() })
    );
    const preventDefault = vi.fn();
    invoke(field(composer.render()), "onKeyDown", {
      key: event.key,
      shiftKey: event.shiftKey,
      nativeEvent: { isComposing: event.isComposing },
      preventDefault,
    });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(mocks.intent.mutate).not.toHaveBeenCalled();
  });

  it("submits an explicit non-composing Enter once and prevents a newline", () => {
    const composer = mount(() =>
      AskComposer({ initial: "Explain my spending", onResult: vi.fn() })
    );
    const preventDefault = vi.fn();
    invoke(field(composer.render()), "onKeyDown", {
      key: "Enter",
      shiftKey: false,
      nativeEvent: { isComposing: false },
      preventDefault,
    });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(mocks.intent.mutate).toHaveBeenCalledTimes(1);
  });

  it.each(["disabled", "pending", "offline", "blank"] as const)(
    "blocks both submit callbacks when %s",
    gate => {
      mocks.online = gate !== "offline";
      mocks.intent.isPending = gate === "pending";
      const composer = mount(() =>
        AskComposer({
          initial: gate === "blank" ? " \n " : "Explain my spending",
          disabled: gate === "disabled",
          onResult: vi.fn(),
        })
      );
      const tree = composer.render();
      const send = one(tree, node => node.props.className === "sb-submit");
      expect(send.props.disabled).toBe(true);
      expect(field(tree).props.disabled).toBe(
        gate === "disabled" || gate === "pending"
      );
      for (const suggestion of suggestions)
        expect(button(tree, suggestion).props.disabled).toBe(
          gate === "disabled" || gate === "pending"
        );
      const voice = one(
        tree,
        node => typeof node.props.setDraft === "function"
      );
      expect(voice.props.disabled).toBe(
        gate === "disabled" || gate === "pending"
      );
      submit(tree);
      invoke(field(tree), "onKeyDown", {
        key: "Enter",
        shiftKey: false,
        nativeEvent: { isComposing: false },
        preventDefault: vi.fn(),
      });
      expect(mocks.intent.mutate).not.toHaveBeenCalled();
      expect(mocks.prepare.mutate).not.toHaveBeenCalled();
    }
  );

  it("allows an offline draft without submitting it on reconnect", () => {
    mocks.online = false;
    const composer = mount(() => AskComposer({ onResult: vi.fn() }));
    invoke(button(composer.render(), suggestions[0]!), "onClick");
    let tree = composer.render();
    expect(field(tree).props.value).toBe(suggestions[0]);
    expect(text(tree)).toContain("You can type a draft while offline.");
    mocks.online = true;
    tree = composer.render();
    expect(field(tree).props.value).toBe(suggestions[0]);
    expect(mocks.intent.mutate).not.toHaveBeenCalled();
    submit(tree);
    expect(mocks.intent.mutate).toHaveBeenCalledTimes(1);
  });
});

describe("customer composer SSR and accessible notices", () => {
  it("is server-safe without browser globals and labels the editable request", () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("navigator", undefined);
    const onResult = vi.fn();
    const html = renderToStaticMarkup(createElement(AskComposer, { onResult }));
    expect(html).toContain('aria-label="Ask SmartBank"');
    expect(html).toContain('aria-label="Voice input options"');
    const captionId = html.match(
      /<textarea[^>]*aria-describedby="([^"]+)"/
    )?.[1];
    expect(captionId).toBeTruthy();
    expect(html).toContain(`id="${captionId}"`);
    expect(html).toMatch(/maxLength="500"/i);
    expect(html).toContain('role="status" aria-live="polite"');
    expect(html).toContain("Type or speak. Check the draft, then ask.");
    expect(html).toContain("approve or send money.");
    expect(mocks.intent.mutate).not.toHaveBeenCalled();
    expect(onResult).not.toHaveBeenCalled();
  });

  it("announces preparation without implying a payment is being sent", () => {
    mocks.intent.isPending = true;
    const html = renderToStaticMarkup(
      createElement(AskComposer, {
        initial: "Explain my spending",
        onResult: vi.fn(),
      })
    );
    expect(html).toContain('aria-label="Preparing your response"');
    expect(html).toContain('role="status" aria-live="polite"');
    expect(html).toContain(
      "Preparing your response. No payment is being sent."
    );
    expect(mocks.intent.mutate).not.toHaveBeenCalled();
  });

  it.each([
    ["UNAUTHORIZED", "Your session may have expired."],
    ["FORBIDDEN", "Your account does not have access to this information."],
    ["INTERNAL_SERVER_ERROR", "We could not load the assistant response."],
  ])(
    "renders a safe alert for %s rather than raw backend details",
    (code, message) => {
      mocks.intent.error = {
        message: "private backend diagnostic",
        data: { code },
      };
      const html = renderToStaticMarkup(
        createElement(AskComposer, { onResult: vi.fn() })
      );
      expect(html).toContain('role="alert"');
      expect(html).toContain(message);
      expect(html).not.toContain("private backend diagnostic");
      expect(mocks.intent.mutate).not.toHaveBeenCalled();
    }
  );

  it("keeps error refresh explicit and delegates only to the supplied callback", () => {
    const retry = vi.fn();
    const tree = ErrorNotice({ message: "Status unavailable", retry });
    expect(tree.props.role).toBe("alert");
    expect(retry).not.toHaveBeenCalled();
    invoke(button(tree, "Refresh status"), "onClick");
    expect(retry).toHaveBeenCalledTimes(1);
    expect(
      elements(ErrorNotice({ message: "Status unavailable" })).some(
        node => node.type === "button"
      )
    ).toBe(false);
    expect(mocks.prepare.mutate).not.toHaveBeenCalled();
  });
});

type VoiceProps = {
  draft: string;
  setDraft: (draft: string) => void;
  disabled: boolean;
};

/** Reach the actual private child through its parent's returned React element. */
function voiceComponent() {
  const composer = mount(() => AskComposer({ onResult: vi.fn() }));
  const child = one(
    composer.render(),
    node => typeof node.props.setDraft === "function"
  );
  expect(typeof child.type).toBe("function");
  return child.type as (props: VoiceProps) => ReactElement;
}

type SpeechResultEvent = {
  results: (Array<{ transcript: string }> & { isFinal: boolean })[];
};

function speechBrowser() {
  class SpeechRecognition {
    static instances: SpeechRecognition[] = [];
    lang = "";
    continuous = true;
    interimResults = false;
    onresult: ((event: SpeechResultEvent) => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    start = vi.fn();
    stop = vi.fn();
    abort = vi.fn();
    constructor() {
      SpeechRecognition.instances.push(this);
    }
  }
  vi.stubGlobal("window", { SpeechRecognition });
  return SpeechRecognition;
}

function transcript(value: string): SpeechResultEvent {
  return {
    results: [Object.assign([{ transcript: value }], { isFinal: true })],
  };
}

function openVoice(tree: ReactNode) {
  invoke(
    one(tree, node => node.props["aria-label"] === "Voice input options"),
    "onClick"
  );
}

function startVoice(tree: ReactNode) {
  const preventDefault = vi.fn();
  invoke(button(tree, "Hold to speak"), "onKeyDown", {
    key: "Enter",
    repeat: false,
    preventDefault,
  });
  expect(preventDefault).toHaveBeenCalledTimes(1);
}

describe("voice draft lifecycle without a browser renderer", () => {
  it("offers the typed fallback without a browser or starting capture", async () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("navigator", undefined);
    const Voice = voiceComponent();
    const setDraft = vi.fn();
    const voice = mount(() => Voice({ draft: "", setDraft, disabled: false }));
    const tree = voice.render();
    expect(text(tree)).toContain(
      "Voice capture is not supported in this browser."
    );
    expect(text(tree)).toContain(
      "Typed requests have exactly the same capabilities."
    );
    expect(elements(tree).some(node => node.props.onPointerDown)).toBe(false);
    expect(setDraft).not.toHaveBeenCalled();
    await restoreReactHooks();
    expect(() =>
      renderToStaticMarkup(
        createElement(Voice, {
          draft: "",
          setDraft,
          disabled: false,
        })
      )
    ).not.toThrow();
  });

  it("starts only on a hold, bounds transcripts to 500, and never submits", () => {
    vi.useFakeTimers();
    const Speech = speechBrowser();
    const Voice = voiceComponent();
    const setDraft = vi.fn();
    let draft = "existing draft";
    const voice = mount(() => Voice({ draft, setDraft, disabled: false }));
    let tree = voice.render();
    voice.commit();
    openVoice(tree);
    tree = voice.render();
    expect(Speech.instances).toHaveLength(0);
    expect(text(tree)).toContain("Do not say a PIN, OTP or account number.");
    startVoice(tree);
    const speech = Speech.instances[0]!;
    expect(speech.start).toHaveBeenCalledTimes(1);
    expect(speech.lang).toBe("en-NG");
    expect(speech.continuous).toBe(false);
    expect(speech.interimResults).toBe(true);
    speech.onresult!(transcript("a".repeat(501)));
    expect(setDraft).toHaveBeenCalledExactlyOnceWith("a".repeat(500));
    draft = setDraft.mock.calls[0]![0];
    tree = voice.render();
    const live = one(
      tree,
      node => node.props.className === "sb-voice-transcript"
    );
    expect(live.props["aria-live"]).toBe("polite");
    expect(text(live)).toBe("a".repeat(500));
    expect(text(tree)).toContain("Nothing is submitted automatically.");
    vi.advanceTimersByTime(15_000);
    expect(speech.stop).toHaveBeenCalledTimes(1);
    expect(mocks.intent.mutate).not.toHaveBeenCalled();
    expect(mocks.prepare.mutate).not.toHaveBeenCalled();
    voice.unmount();
  });

  it.each(["Discard", "close", "unmount", "Use text draft"] as const)(
    "cancels capture on %s and ignores callbacks already queued by the provider",
    action => {
      vi.useFakeTimers();
      const Speech = speechBrowser();
      const Voice = voiceComponent();
      const setDraft = vi.fn();
      let draft = "original draft";
      const voice = mount(() => Voice({ draft, setDraft, disabled: false }));
      openVoice(voice.render());
      voice.commit();
      startVoice(voice.render());
      const speech = Speech.instances[0]!;
      const lateResult = speech.onresult!;
      const lateError = speech.onerror!;
      const lateEnd = speech.onend!;
      speech.onresult!(transcript("captured words"));
      draft = "captured words";
      const tree = voice.render();
      setDraft.mockClear();
      if (action === "unmount") voice.unmount();
      else if (action === "close")
        invoke(
          one(tree, node => typeof node.props.onOpenChange === "function"),
          "onOpenChange",
          false
        );
      else invoke(button(tree, action), "onClick");
      expect(speech.abort).toHaveBeenCalledTimes(1);
      expect(speech.onresult).toBeNull();
      expect(speech.onerror).toBeNull();
      expect(speech.onend).toBeNull();
      if (action === "Discard" || action === "close")
        expect(setDraft).toHaveBeenCalledExactlyOnceWith("original draft");
      else expect(setDraft).not.toHaveBeenCalled();
      setDraft.mockClear();
      lateResult(transcript("late words must be ignored"));
      lateError({ error: "not-allowed" });
      lateEnd();
      expect(setDraft).not.toHaveBeenCalled();
      vi.advanceTimersByTime(15_000);
      expect(speech.stop).not.toHaveBeenCalled();
      expect(mocks.intent.mutate).not.toHaveBeenCalled();
      expect(mocks.prepare.mutate).not.toHaveBeenCalled();
      if (action !== "unmount") {
        expect(
          elements(voice.render()).some(node => node.type === ErrorNotice)
        ).toBe(false);
        voice.unmount();
      }
    }
  );

  it("shows a permission error as an alert and leaves the draft editable", () => {
    vi.useFakeTimers();
    const Speech = speechBrowser();
    const Voice = voiceComponent();
    const setDraft = vi.fn();
    const voice = mount(() =>
      Voice({ draft: "keep this", setDraft, disabled: false })
    );
    openVoice(voice.render());
    voice.commit();
    startVoice(voice.render());
    Speech.instances[0]!.onerror!({ error: "not-allowed" });
    const tree = voice.render();
    const error = one(tree, node => node.type === ErrorNotice);
    const html = renderToStaticMarkup(error);
    expect(html).toContain('role="alert"');
    expect(html).toContain(
      "Microphone permission was not granted. You can type instead."
    );
    expect(setDraft).not.toHaveBeenCalled();
    expect(mocks.intent.mutate).not.toHaveBeenCalled();
    voice.unmount();
  });
});

const recipients: Beneficiary[] = [
  {
    id: "ada-1",
    name: "Ada Okafor",
    bank: "First Sample Bank",
    maskedAccount: "•• 1234",
    initials: "AO",
  },
  {
    id: "ada-2",
    name: "Ada Obi",
    bank: "Second Sample Bank",
    maskedAccount: "•• 5678",
    initials: "AO",
  },
];

// Only the bootstrap fields consumed by TransferForm are needed in this isolated view.
const transferData = {
  mode: "sandbox",
  accounts: [
    {
      id: "current",
      name: "Current account",
      maskedAccount: "•• 4321",
      balanceMinor: "9000000",
      currency: "NGN",
    },
    {
      id: "savings",
      name: "Savings account",
      maskedAccount: "•• 8765",
      balanceMinor: "5000000",
      currency: "NGN",
    },
  ],
  beneficiaries: recipients,
} satisfies Pick<Bootstrap, "mode" | "accounts" | "beneficiaries">;

function transferResult(
  candidates: Beneficiary[],
  unsupportedTiming = false
): NonNullable<IntentResult["transfer"]> {
  return {
    amount: "25000",
    narration: "Rent",
    beneficiaryQuery: "Ada",
    candidates,
    unsupportedTiming,
  };
}

describe("transfer preparation remains an explicit human-controlled step", () => {
  it.each([
    [recipients, "More than one saved recipient matches."],
    [[], "We could not match that name."],
  ] as const)(
    "announces clarification without selecting or preparing a recipient %#",
    (candidates, message) => {
      const onPrepared = vi.fn();
      const result = transferResult([...candidates]);
      const html = renderToStaticMarkup(
        createElement(TransferForm, {
          data: transferData as Bootstrap,
          result,
          onPrepared,
        })
      );
      expect(html).toContain(
        'class="sb-recipient-clarification" role="status"'
      );
      expect(html).toContain(message);
      expect(html).toContain('aria-label="Transfer progress"');
      expect(html).toContain('aria-current="step"');
      expect(html).toContain("Review &amp; authorise");
      expect(html).toContain("Create transfer review");
      expect(html).not.toContain('checked=""');
      for (const recipient of recipients) {
        expect(html).toContain(recipient.name);
        expect(html).toContain(recipient.bank);
        expect(html).toContain(recipient.maskedAccount);
      }
      expect(mocks.prepare.mutate).not.toHaveBeenCalled();
      expect(onPrepared).not.toHaveBeenCalled();
    }
  );

  it("requires recipient choice and timing confirmation before preparing only a review", () => {
    const randomUUID = vi.fn(() => "00000000-0000-4000-8000-000000000001");
    vi.stubGlobal("crypto", { randomUUID });
    const onPrepared = vi.fn();
    const transfer = mount(() =>
      TransferForm({
        data: transferData as Bootstrap,
        result: transferResult(recipients, true),
        onPrepared,
      })
    );
    let tree = transfer.render();
    submit(tree);
    expect(mocks.prepare.mutate).not.toHaveBeenCalled();
    const validation = one(
      transfer.render(),
      node => node.type === ErrorNotice
    );
    expect(validation.props.message).toContain("Choose a beneficiary");
    invoke(
      one(tree, node => node.type === "input" && node.props.value === "ada-2"),
      "onChange"
    );
    tree = transfer.render();
    submit(tree);
    expect(mocks.prepare.mutate).not.toHaveBeenCalled();
    invoke(
      one(
        tree,
        node => node.type === "input" && node.props.type === "checkbox"
      ),
      "onChange",
      { target: { checked: true } }
    );
    tree = transfer.render();
    invoke(
      one(tree, node => node.type === "select"),
      "onChange",
      { target: { value: "savings" } }
    );
    tree = transfer.render();
    expect(mocks.prepare.mutate).not.toHaveBeenCalled();
    submit(tree);
    expect(mocks.prepare.mutate).toHaveBeenCalledExactlyOnceWith(
      {
        sourceAccountId: "savings",
        beneficiaryId: "ada-2",
        amount: "25000",
        narration: "Rent",
        idempotencyKey: "00000000-0000-4000-8000-000000000001",
      },
      { onSuccess: expect.any(Function) }
    );
    expect(onPrepared).not.toHaveBeenCalled();
    expect(mocks.intent.mutate).not.toHaveBeenCalled();
    const options = mocks.prepareHook.mock.calls.at(-1)![0] as {
      networkMode: string;
      retry: boolean;
    };
    expect(options.networkMode).toBe("always");
    expect(options.retry).toBe(false);
    expect(options).not.toHaveProperty("onSuccess");
    const request = mocks.prepare.mutate.mock.calls[0]![1] as {
      onSuccess: (state: { id: string }) => void;
    };
    request.onSuccess({ id: "review-1" });
    expect(onPrepared).toHaveBeenCalledExactlyOnceWith("review-1");
    submit(transfer.render());
    expect(randomUUID).toHaveBeenCalledTimes(1);
    expect(mocks.prepare.mutate.mock.calls[1]![0]).toEqual(
      mocks.prepare.mutate.mock.calls[0]![0]
    );
  });

  it.each(["offline", "pending", "disabled", "disconnected"] as const)(
    "does not prepare even valid details when %s",
    gate => {
      mocks.online = gate !== "offline";
      mocks.prepare.isPending = gate === "pending";
      const data = {
        ...transferData,
        mode: gate === "disconnected" ? "disconnected" : "sandbox",
      } as Bootstrap;
      const transfer = mount(() =>
        TransferForm({
          data,
          result: transferResult([recipients[0]!]),
          disabled: gate === "disabled",
          onPrepared: vi.fn(),
        })
      );
      const tree = transfer.render();
      const send = one(
        tree,
        node =>
          node.type === "button" && node.props.className === "sb-button sb-full"
      );
      expect(send.props.disabled).toBe(true);
      const draftFields = one(
        tree,
        node =>
          node.type === "fieldset" && node.props.className === "sb-draft-fields"
      );
      expect(draftFields.props.disabled).toBe(
        gate === "disabled" || gate === "pending"
      );
      const controls = (root: ReactNode) =>
        elements(root).filter(
          node => node.type === "input" || node.type === "select"
        );
      expect(controls(draftFields)).toHaveLength(4);
      expect(controls(draftFields)).toEqual(controls(tree));
      submit(tree);
      expect(mocks.prepare.mutate).not.toHaveBeenCalled();
      if (gate === "offline") {
        expect(text(tree)).toContain("it will not be submitted automatically.");
        mocks.online = true;
        transfer.render();
        expect(mocks.prepare.mutate).not.toHaveBeenCalled();
      }
    }
  );
});

describe("component pending notifications", () => {
  // These checks exercise component effects, not TanStack observer unmount behavior.
  it.each(["composer", "transfer"] as const)(
    "notifies pending changes and clears the parent flag on %s cleanup",
    component => {
      const onPendingChange = vi.fn();
      const mutation = component === "composer" ? mocks.intent : mocks.prepare;
      const view = mount(() =>
        component === "composer"
          ? AskComposer({ onResult: vi.fn(), onPendingChange })
          : TransferForm({
              data: transferData as Bootstrap,
              result: transferResult([recipients[0]!]),
              onPrepared: vi.fn(),
              onPendingChange,
            })
      );
      view.render();
      expect(onPendingChange).not.toHaveBeenCalled();
      view.commit();
      expect(onPendingChange.mock.calls).toEqual([[false]]);
      mutation.isPending = true;
      view.render();
      view.commit();
      expect(onPendingChange.mock.calls).toEqual([[false], [true]]);
      view.render();
      view.commit();
      expect(onPendingChange.mock.calls).toEqual([[false], [true]]);
      view.unmount();
      expect(onPendingChange.mock.calls).toEqual([[false], [true], [false]]);
      expect(mocks.intent.mutate).not.toHaveBeenCalled();
      expect(mocks.prepare.mutate).not.toHaveBeenCalled();
    }
  );
});

describe("connection notice disclosures", () => {
  it("keeps secondary details collapsed and announces the summary politely", () => {
    const html = renderToStaticMarkup(
      createElement(ConnectionNotice, {
        online: true,
        mode: "sandbox",
        prefix: "/banking",
        integration: { accounts: false, coreBanking: false, mlAdvice: false },
      })
    );
    expect(html).toContain(
      'role="status" aria-live="polite" aria-atomic="true"'
    );
    expect(html).toContain("Live bank and ML services are unavailable");
    expect(html).toContain("No real money moves.");
    expect(html).toContain('<details class="sb-connection-details">');
    expect(html).toContain("Connection details &amp; safety");
    expect(html).not.toMatch(/<details[^>]*\bopen(?:=|\s|>)/);
    const titleId = html.match(/<section[^>]*aria-labelledby="([^"]+)"/)?.[1];
    expect(titleId).toBeTruthy();
    expect(html).toContain(`<h2 id="${titleId}">`);
    expect(html).toContain("does not reconnect a bank or resend a payment.");
    expect(mocks.intent.mutate).not.toHaveBeenCalled();
    expect(mocks.prepare.mutate).not.toHaveBeenCalled();
  });

  it("does not mistake configured integrations or connectivity for verified live health", () => {
    const html = renderToStaticMarkup(
      createElement(ConnectionNotice, {
        online: true,
        prefix: "/app",
        integration: { accounts: true, coreBanking: true, mlAdvice: true },
      })
    );
    expect(html).toContain("Live service status is not verified");
    expect(html).toContain(
      "The bank integration is configured, but live availability is not verified."
    );
    expect(html).toContain("Any advice is advisory only.");
    expect(html).toContain("Being online does not confirm a bank connection.");
  });

  it("prioritises offline status even before bootstrap and never promises queued work", () => {
    const html = renderToStaticMarkup(
      createElement(ConnectionNotice, {
        online: false,
        prefix: "/banking",
      })
    );
    expect(html).toContain("You&#x27;re offline");
    expect(html).toContain("Samples already loaded remain browsable.");
    expect(html).toContain("No payments are queued");
    expect(html).toContain("or automatically retried.");
    expect(html).toContain(
      "Reconnect to the internet, then refresh read-only status."
    );
  });

  it.each([
    ["/app", "/app/help"],
    ["/app///", "/app/help"],
    ["/banking", "/banking/help"],
    ["https://example.invalid", "/banking/help"],
    ["//example.invalid", "/banking/help"],
  ])("limits help from %s to an existing customer route", (prefix, href) => {
    const html = renderToStaticMarkup(
      createElement(ConnectionNotice, {
        online: true,
        prefix,
      })
    );
    expect(html).toContain(`href="${href}"`);
    expect(html).not.toContain('href="https://');
    expect(html).not.toContain('href="//');
  });
});
