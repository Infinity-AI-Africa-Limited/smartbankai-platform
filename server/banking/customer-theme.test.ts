import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type EffectCallback,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CUSTOMER_THEME_KEY,
  loadCustomerTheme,
  parseCustomerTheme,
  saveCustomerTheme,
  type CustomerTheme,
} from "../../shared/customer-theme";
import { useCustomerTheme } from "../../client/src/hooks/useCustomerTheme";
import { CustomerThemeToggle } from "../../client/src/components/banking/CustomerThemeToggle";

vi.mock("react", async importOriginal => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: vi.fn(actual.useState),
    useEffect: vi.fn(actual.useEffect),
    useRef: vi.fn(actual.useRef),
    useCallback: vi.fn(actual.useCallback),
  };
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  const actual = await vi.importActual<typeof import("react")>("react");
  vi.mocked(useState).mockImplementation(actual.useState);
  vi.mocked(useEffect).mockImplementation(actual.useEffect);
  vi.mocked(useRef).mockImplementation(actual.useRef);
  vi.mocked(useCallback).mockImplementation(actual.useCallback);
});

function storageWith(value: string | null = null) {
  const values = new Map<string, string>();
  if (value !== null) values.set(CUSTOMER_THEME_KEY, value);
  return {
    values,
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, next: string) => {
      values.set(key, next);
    }),
  };
}

describe("bounded customer-theme preference", () => {
  it.each(["light", "dark"] as const)("accepts exact %s", theme => {
    expect(parseCustomerTheme(theme)).toBe(theme);
  });

  it.each([
    null,
    undefined,
    "",
    "LIGHT",
    "Dark",
    " light",
    "light ",
    "light\n",
    "dark\u0000",
    "system",
    "auto",
    "false",
    true,
    1,
    ["light"],
    { theme: "light" },
    '{"theme":"light"}',
    "<script>light</script>",
    "light".repeat(20_000),
  ])("defaults to dark for invalid value %#", value => {
    expect(parseCustomerTheme(value)).toBe("dark");
  });

  it("does not coerce objects or execute their string conversion", () => {
    const toString = vi.fn(() => "light");
    expect(parseCustomerTheme({ toString })).toBe("dark");
    expect(toString).not.toHaveBeenCalled();
  });

  it("reads and writes only the exact nonsensitive preference key", () => {
    expect(CUSTOMER_THEME_KEY).toBe("smartbank-customer-theme-v1");
    const storage = storageWith();
    storage.values.set("theme", "light");
    storage.values.set("account", "must-not-be-read");
    storage.values.set("search", "must-not-be-read");
    expect(loadCustomerTheme(() => storage)).toEqual({
      theme: "dark",
      storageAvailable: true,
    });
    expect(saveCustomerTheme(() => storage, "light")).toBe(true);
    expect(loadCustomerTheme(() => storage)).toEqual({
      theme: "light",
      storageAvailable: true,
    });
    expect(saveCustomerTheme(() => storage, "dark")).toBe(true);
    expect(loadCustomerTheme(() => storage).theme).toBe("dark");
    expect(storage.getItem.mock.calls).toEqual([
      [CUSTOMER_THEME_KEY],
      [CUSTOMER_THEME_KEY],
      [CUSTOMER_THEME_KEY],
    ]);
    expect(storage.setItem.mock.calls).toEqual([
      [CUSTOMER_THEME_KEY, "light"],
      [CUSTOMER_THEME_KEY, "dark"],
    ]);
    expect(storage.values.get("theme")).toBe("light");
    expect(storage.values.get("account")).toBe("must-not-be-read");
    expect(storage.values.get("search")).toBe("must-not-be-read");
  });

  it.each([null, "light", "dark", "LIGHT", "system"])(
    "loads cached value %j without normalizing or persisting it",
    value => {
      const storage = storageWith(value);
      expect(loadCustomerTheme(() => storage)).toEqual({
        theme: value === "light" ? "light" : "dark",
        storageAvailable: true,
      });
      expect(storage.setItem).not.toHaveBeenCalled();
    }
  );

  it("handles blocked access, unavailable storage, and read/write failures", () => {
    const blocked = () => {
      throw new Error("Storage access denied");
    };
    const failed = {
      getItem: vi.fn(() => {
        throw new Error("Read denied");
      }),
      setItem: vi.fn(() => {
        throw new Error("Quota exceeded");
      }),
    };
    for (const getStorage of [
      blocked,
      () => undefined as never,
      () => failed,
    ]) {
      expect(loadCustomerTheme(getStorage)).toEqual({
        theme: "dark",
        storageAvailable: false,
      });
      expect(saveCustomerTheme(getStorage, "light")).toBe(false);
    }
  });

  it.each(["system", "LIGHT", " light", null, { theme: "light" }])(
    "never persists an invalid runtime preference %#",
    value => {
      const storage = storageWith();
      expect(saveCustomerTheme(() => storage, value as CustomerTheme)).toBe(
        false
      );
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(storage.values.size).toBe(0);
    }
  );
});

/** Minimal state/ref/effect lifecycle for this single-hook instance in node Vitest. */
function mountHook() {
  let initialized = false;
  let state: unknown;
  let ref: { current: unknown } | undefined;
  let effect: EffectCallback | undefined;
  let nextDeps: readonly unknown[] | undefined;
  let committedDeps: readonly unknown[] | undefined;
  let cleanup: (() => void) | undefined;
  const setState = vi.fn((next: unknown) => {
    state = typeof next === "function" ? next(state) : next;
  });
  vi.mocked(useState).mockImplementation(((initial: unknown) => {
    if (!initialized) {
      state = typeof initial === "function" ? initial() : initial;
      initialized = true;
    }
    return [state, setState];
  }) as unknown as typeof useState);
  vi.mocked(useRef).mockImplementation(((initial: unknown) => {
    ref ??= { current: initial };
    return ref;
  }) as typeof useRef);
  vi.mocked(useCallback).mockImplementation(callback => callback);
  vi.mocked(useEffect).mockImplementation((callback, deps) => {
    effect = callback;
    nextDeps = deps;
  });
  const render = () => useCustomerTheme();
  const commit = () => {
    if (
      committedDeps &&
      nextDeps?.every((value, index) =>
        Object.is(value, committedDeps?.[index])
      )
    )
      return;
    cleanup?.();
    const result = effect?.();
    cleanup = typeof result === "function" ? result : undefined;
    committedDeps = nextDeps;
  };
  return { render, commit, unmount: () => cleanup?.(), setState };
}

function bodyWith(previous?: string) {
  const dataset: { smartbankTheme?: string } = {};
  if (previous !== undefined) dataset.smartbankTheme = previous;
  return {
    dataset,
    getAttribute: vi.fn((key: string) =>
      key === "data-smartbank-theme" ? (dataset.smartbankTheme ?? null) : null
    ),
    setAttribute: vi.fn((key: string, value: string) => {
      if (key === "data-smartbank-theme") dataset.smartbankTheme = value;
    }),
    removeAttribute: vi.fn((key: string) => {
      if (key === "data-smartbank-theme") delete dataset.smartbankTheme;
    }),
    classList: { add: vi.fn(), remove: vi.fn() },
  };
}

describe("isolated customer theme hook", () => {
  it("renders on the server without window, document or navigator", () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("navigator", undefined);
    function Probe() {
      const { theme, storageAvailable } = useCustomerTheme();
      return createElement("span", null, `${theme}/${storageAvailable}`);
    }
    expect(renderToStaticMarkup(createElement(Probe))).toBe(
      "<span>dark/false</span>"
    );
  });

  it.each([null, "light", "dark", "LIGHT", " light ", "system"])(
    "initializes cached value %j without writes or banking requests",
    value => {
      const storage = storageWith(value);
      const body = bodyWith();
      const fetch = vi.fn();
      const rootClasses = { add: vi.fn(), remove: vi.fn() };
      vi.stubGlobal("window", { localStorage: storage });
      vi.stubGlobal("document", {
        body,
        documentElement: { classList: rootClasses },
      });
      vi.stubGlobal("navigator", undefined);
      vi.stubGlobal("fetch", fetch);
      const hook = mountHook();
      const result = hook.render();
      expect(result.theme).toBe(value === "light" ? "light" : "dark");
      expect(result.storageAvailable).toBe(true);
      expect(Object.keys(result).sort()).toEqual([
        "storageAvailable",
        "theme",
        "toggleTheme",
      ]);
      expect(typeof result.toggleTheme).toBe("function");
      hook.commit();
      expect(body.dataset.smartbankTheme).toBe(result.theme);
      expect(storage.getItem).toHaveBeenCalledExactlyOnceWith(
        CUSTOMER_THEME_KEY
      );
      expect(storage.setItem).not.toHaveBeenCalled();
      hook.render();
      hook.commit();
      expect(storage.getItem).toHaveBeenCalledTimes(1);
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(rootClasses.add).not.toHaveBeenCalled();
      expect(rootClasses.remove).not.toHaveBeenCalled();
      expect(body.classList.add).not.toHaveBeenCalled();
      expect(body.classList.remove).not.toHaveBeenCalled();
      hook.unmount();
      expect(body.dataset.smartbankTheme).toBeUndefined();
    }
  );

  it("persists only explicit toggles and applies them without reload", () => {
    const storage = storageWith();
    const body = bodyWith();
    const reload = vi.fn();
    vi.stubGlobal("window", { localStorage: storage, location: { reload } });
    vi.stubGlobal("document", { body });
    const hook = mountHook();
    let result = hook.render();
    hook.commit();
    expect(result.theme).toBe("dark");
    expect(storage.setItem).not.toHaveBeenCalled();
    result.toggleTheme();
    result = hook.render();
    hook.commit();
    expect(result.theme).toBe("light");
    expect(body.dataset.smartbankTheme).toBe("light");
    expect(result.storageAvailable).toBe(true);
    expect(storage.setItem.mock.calls).toEqual([[CUSTOMER_THEME_KEY, "light"]]);
    result.toggleTheme();
    result = hook.render();
    hook.commit();
    expect(result.theme).toBe("dark");
    expect(body.dataset.smartbankTheme).toBe("dark");
    expect(storage.setItem.mock.calls).toEqual([
      [CUSTOMER_THEME_KEY, "light"],
      [CUSTOMER_THEME_KEY, "dark"],
    ]);
    expect(reload).not.toHaveBeenCalled();
    hook.unmount();
    expect(body.dataset.smartbankTheme).toBeUndefined();
  });

  it("handles repeated clicks before a rerender without stale-state writes", () => {
    const storage = storageWith();
    vi.stubGlobal("window", { localStorage: storage });
    vi.stubGlobal("document", undefined);
    const hook = mountHook();
    const { toggleTheme } = hook.render();
    toggleTheme();
    toggleTheme();
    toggleTheme();
    expect(hook.render().theme).toBe("light");
    expect(storage.setItem.mock.calls).toEqual([
      [CUSTOMER_THEME_KEY, "light"],
      [CUSTOMER_THEME_KEY, "dark"],
      [CUSTOMER_THEME_KEY, "light"],
    ]);
    // Updater functions can be replayed by React; persistence must not live inside one.
    expect(
      hook.setState.mock.calls.every(([value]) => typeof value === "object")
    ).toBe(true);
    hook.commit();
    hook.unmount();
  });

  it.each(["access", "read", "write"])(
    "continues toggling in memory when storage fails at %s",
    failure => {
      const storage = storageWith(failure === "write" ? "light" : null);
      if (failure === "read")
        storage.getItem.mockImplementation(() => {
          throw new Error("Blocked read");
        });
      storage.setItem.mockImplementation(() => {
        throw new Error("Blocked write");
      });
      const browser =
        failure === "access"
          ? Object.defineProperty({}, "localStorage", {
              get() {
                throw new Error("Blocked access");
              },
            })
          : { localStorage: storage };
      const body = bodyWith();
      vi.stubGlobal("window", browser);
      vi.stubGlobal("document", { body });
      const hook = mountHook();
      let result = hook.render();
      hook.commit();
      expect(result.theme).toBe(failure === "write" ? "light" : "dark");
      expect(result.storageAvailable).toBe(failure === "write");
      result.toggleTheme();
      result = hook.render();
      hook.commit();
      expect(result.theme).toBe(failure === "write" ? "dark" : "light");
      expect(result.storageAvailable).toBe(false);
      expect(body.dataset.smartbankTheme).toBe(result.theme);
      result.toggleTheme();
      result = hook.render();
      hook.commit();
      expect(result.theme).toBe(failure === "write" ? "light" : "dark");
      expect(body.dataset.smartbankTheme).toBe(result.theme);
      hook.unmount();
      expect(body.dataset.smartbankTheme).toBeUndefined();
    }
  );

  it("can recover storage availability on a later explicit toggle", () => {
    const storage = storageWith();
    storage.setItem.mockImplementationOnce(() => {
      throw new Error("Quota");
    });
    vi.stubGlobal("window", { localStorage: storage });
    vi.stubGlobal("document", undefined);
    const hook = mountHook();
    hook.render().toggleTheme();
    expect(hook.render()).toMatchObject({
      theme: "light",
      storageAvailable: false,
    });
    hook.render().toggleTheme();
    expect(hook.render()).toMatchObject({
      theme: "dark",
      storageAvailable: true,
    });
    expect(storage.values.get(CUSTOMER_THEME_KEY)).toBe("dark");
    hook.commit();
    hook.unmount();
  });

  it.each([undefined, "", "light", "dark", "previous-owner-value"])(
    "restores prior body attribute %j after multiple changes",
    previous => {
      const storage = storageWith();
      const body = bodyWith(previous);
      vi.stubGlobal("window", { localStorage: storage });
      vi.stubGlobal("document", { body });
      const hook = mountHook();
      let result = hook.render();
      hook.commit();
      expect(body.dataset.smartbankTheme).toBe("dark");
      result.toggleTheme();
      result = hook.render();
      hook.commit();
      expect(body.dataset.smartbankTheme).toBe("light");
      result.toggleTheme();
      hook.render();
      hook.commit();
      expect(body.dataset.smartbankTheme).toBe("dark");
      hook.unmount();
      expect(body.dataset.smartbankTheme).toBe(previous);
      expect(
        body.getAttribute.mock.calls.every(
          ([key]) => key === "data-smartbank-theme"
        )
      ).toBe(true);
      expect(
        body.setAttribute.mock.calls.every(
          ([key]) => key === "data-smartbank-theme"
        )
      ).toBe(true);
      expect(
        body.removeAttribute.mock.calls.every(
          ([key]) => key === "data-smartbank-theme"
        )
      ).toBe(true);
    }
  );

  it("tolerates absent browser and body during effects and explicit toggles", () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("document", { body: null });
    vi.stubGlobal("navigator", undefined);
    const hook = mountHook();
    const result = hook.render();
    expect(result).toMatchObject({ theme: "dark", storageAvailable: false });
    hook.commit();
    expect(() => result.toggleTheme()).not.toThrow();
    expect(hook.render()).toMatchObject({
      theme: "light",
      storageAvailable: false,
    });
    hook.commit();
    expect(() => hook.unmount()).not.toThrow();
  });
});

describe("customer theme switch", () => {
  it.each(["dark", "light"] as const)(
    "has stable accessible name and current %s mode",
    theme => {
      const onToggle = vi.fn();
      const html = renderToStaticMarkup(
        createElement(CustomerThemeToggle, { theme, onToggle })
      );
      expect(html).toContain(
        '<button type="button" class="sb-theme-toggle" role="switch"'
      );
      expect(html).toContain('aria-label="Dark mode"');
      expect(html).toContain(`aria-checked="${theme === "dark"}"`);
      expect(html).toContain(
        `title="Switch to ${theme === "dark" ? "light" : "dark"} mode"`
      );
      expect(html).toContain(
        `<span>${theme === "dark" ? "Dark" : "Light"}</span>`
      );
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('focusable="false"');
      expect(html).not.toContain("disabled");
      expect(html).not.toContain("tabindex");
      expect(onToggle).not.toHaveBeenCalled();
    }
  );

  it("delegates native button activation only to the supplied callback", () => {
    const onToggle = vi.fn();
    const element = CustomerThemeToggle({ theme: "dark", onToggle });
    expect(element.type).toBe("button");
    expect(element.props.onClick).toBe(onToggle);
    expect(element.props.onKeyDown).toBeUndefined();
    expect(element.props.onKeyUp).toBeUndefined();
    element.props.onClick();
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
