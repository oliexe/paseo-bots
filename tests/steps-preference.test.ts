import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeviceStore, type DraftStorage } from "../client/device-store";

const storageMock = vi.hoisted(() => ({
  current: null as DeviceStore | null,
}));
vi.mock("../client/chat/composer/storage", () => ({
  useDeviceStorage: () => storageMock.current,
}));

import { AGENT_STEPS_KEY, AgentStepsStore, useAgentStepsLevel } from "../client/chat/stream/steps-preference";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function memoryStorage(initial: string | null = null): DraftStorage & {
  hydrate(value: string | null): void;
  writes: string[];
  errors: unknown[];
} {
  let stored = initial;
  const listeners = new Set<() => void>();
  const writes: string[] = [];
  const errors: unknown[] = [];
  return {
    writes,
    errors,
    readItemSync: (key) => (key === AGENT_STEPS_KEY ? stored : null),
    readItem: async (key) => (key === AGENT_STEPS_KEY ? stored : null),
    writeItem: async (key, value) => {
      if (key !== AGENT_STEPS_KEY) return;
      stored = value;
      writes.push(value);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reportError: (error) => errors.push(error),
    hydrate: (value) => {
      stored = value;
      for (const listener of listeners) listener();
    },
  };
}

let root: ReactTestRenderer | undefined;

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  storageMock.current = null;
});

describe("AgentStepsStore", () => {
  it("reads the initial preference and notifies subscribers synchronously on change", () => {
    const storage = memoryStorage("detailed");
    const store = new AgentStepsStore(storage);
    expect(store.get()).toBe("detailed");

    const listener = vi.fn();
    const unsub = store.subscribe(listener);
    store.set("simple");
    expect(store.get()).toBe("simple");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(storage.writes).toEqual(["simple"]);

    // Setting the same level again doesn't emit a redundant notification.
    store.set("simple");
    expect(listener).toHaveBeenCalledTimes(1);
    unsub();
  });

  it("keeps syncing incoming storage changes after local writes (e.g. from another window)", async () => {
    const device = new DeviceStore();
    let resolveSave!: (ok: boolean) => void;
    const save = vi.fn(() => new Promise<boolean>((resolve) => { resolveSave = resolve; }));
    const reload = vi.fn(async () => {});
    device.update({ status: "ready", revision: "rev-1", values: { items: {} }, save, reload });

    const store = new AgentStepsStore(device);
    expect(store.get()).toBe("standard");

    const listener = vi.fn();
    store.subscribe(listener);

    // Local dirty write survives an incoming stale revision while saving.
    store.set("detailed");
    expect(store.get()).toBe("detailed");
    await Promise.resolve();
    expect(save).toHaveBeenCalledTimes(1);
    device.update({ status: "ready", revision: "rev-2", values: { items: { [AGENT_STEPS_KEY]: { value: "simple", updatedAt: 1 } } }, save, reload });
    expect(store.get()).toBe("detailed");

    resolveSave(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Once saved, subsequent updates from another window propagate cleanly.
    device.update({ status: "ready", revision: "rev-3", values: { items: { [AGENT_STEPS_KEY]: { value: "simple", updatedAt: 2 } } }, save, reload });
    expect(store.get()).toBe("simple");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("forwards write rejections to storage.reportError", async () => {
    const storage = memoryStorage(null);
    storage.writeItem = async () => {
      throw new Error("disk full");
    };
    const store = new AgentStepsStore(storage);
    store.set("simple");
    await Promise.resolve();
    expect(storage.errors).toHaveLength(1);
  });

  it("keeps a stable subscription across re-renders in useAgentStepsLevel", async () => {
    const device = new DeviceStore();
    const deviceSubscribeSpy = vi.spyOn(device, "subscribe");
    const storeSubscribeSpy = vi.spyOn(AgentStepsStore.prototype, "subscribe");
    storageMock.current = device;

    let latestLevel = "";
    function Probe({ tick }: { tick: number }) {
      const [level] = useAgentStepsLevel();
      latestLevel = `${level}:${tick}`;
      return null;
    }

    await act(async () => {
      root = create(createElement(Probe, { tick: 1 }));
    });
    expect(latestLevel).toBe("standard:1");
    expect(deviceSubscribeSpy).toHaveBeenCalledTimes(1);
    expect(storeSubscribeSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      root!.update(createElement(Probe, { tick: 2 }));
    });
    expect(latestLevel).toBe("standard:2");
    expect(deviceSubscribeSpy).toHaveBeenCalledTimes(1);
    expect(storeSubscribeSpy).toHaveBeenCalledTimes(1);
  });
});
