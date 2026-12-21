import { useEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSurfaceVisibility } from "../client/useSurfaceVisibility";

const appState = vi.hoisted(() => ({
  currentState: "active" as string | null,
  listeners: new Set<() => void>(),
}));
vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  AppState: {
    get currentState() {
      return appState.currentState;
    },
    addEventListener: (_type: string, listener: () => void) => {
      appState.listeners.add(listener);
      return { remove: () => appState.listeners.delete(listener) };
    },
  },
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function element(overrides: Record<string, unknown> = {}) {
  return {
    clientWidth: 800,
    clientHeight: 600,
    isConnected: true,
    parentElement: null,
    getAttribute: (_name: string): string | null => null,
    style: { display: "flex" as string, visibility: "visible" as string },
    ...overrides,
  };
}

let root: ReactTestRenderer | undefined;
let latest!: ReturnType<typeof useSurfaceVisibility>;

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  appState.currentState = "active";
  appState.listeners.clear();
  vi.unstubAllGlobals();
});

function Harness({ node }: { node: unknown }) {
  const visibility = useSurfaceVisibility();
  latest = visibility;
  useEffect(() => {
    visibility.ref(node as never);
  }, [node, visibility.ref]);
  return null;
}

async function mount(node: unknown) {
  await act(async () => {
    root = create(<Harness node={node} />);
  });
}

async function attach(node: unknown) {
  await act(async () => {
    root!.update(<Harness node={node} />);
  });
}

describe("useSurfaceVisibility dormant state", () => {
  it("stays non-dormant without a DOM node so tests and the first frame never flicker", async () => {
    vi.stubGlobal("window", { getComputedStyle: (node: { style: unknown }) => node.style });
    await mount(null);
    expect(latest.visible).toBe(false);
    expect(latest.dormant).toBe(false);
  });

  it("becomes dormant when the node or an ancestor is explicitly hidden, and wakes when shown again", async () => {
    vi.stubGlobal("window", { getComputedStyle: (node: { style: unknown }) => node.style });
    const node = element();
    await mount(node);
    expect(latest.visible).toBe(true);
    expect(latest.dormant).toBe(false);

    const parent = element({ style: { display: "none", visibility: "visible" } });
    const hiddenNode = element({ parentElement: parent });
    await attach(hiddenNode);
    expect(latest.visible).toBe(false);
    expect(latest.dormant).toBe(true);
    expect(latest.explicitlyHidden).toBe(true);

    await attach(node);
    expect(latest.visible).toBe(true);
    expect(latest.dormant).toBe(false);
    expect(latest.explicitlyHidden).toBe(false);
  });

  it("becomes dormant when the app backgrounds and wakes on foreground", async () => {
    vi.stubGlobal("window", { getComputedStyle: (node: { style: unknown }) => node.style });
    await mount(element());
    expect(latest.visible).toBe(true);
    expect(latest.dormant).toBe(false);
    expect(latest.explicitlyHidden).toBe(false);

    await act(async () => {
      appState.currentState = "background";
      for (const listener of appState.listeners) listener();
    });
    expect(latest.visible).toBe(false);
    expect(latest.dormant).toBe(true);
    expect(latest.explicitlyHidden).toBe(false);

    await act(async () => {
      appState.currentState = "active";
      for (const listener of appState.listeners) listener();
    });
    expect(latest.visible).toBe(true);
    expect(latest.dormant).toBe(false);
    expect(latest.explicitlyHidden).toBe(false);
  });

  it("re-renders dormant on app background changes even while no node is visible", async () => {
    vi.stubGlobal("window", { getComputedStyle: (node: { style: unknown }) => node.style });
    await mount(null);
    expect(latest.visible).toBe(false);
    expect(latest.dormant).toBe(false);

    await act(async () => {
      appState.currentState = "background";
      for (const listener of appState.listeners) listener();
    });
    expect(latest.dormant).toBe(true);

    await act(async () => {
      appState.currentState = "active";
      for (const listener of appState.listeners) listener();
    });
    expect(latest.dormant).toBe(false);
  });
});
