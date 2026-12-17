import { useCallback, useSyncExternalStore } from "react";
import type { DeviceStore, DraftStorage } from "../../device-store";
import { useDeviceStorage } from "../composer/storage";
import { DEFAULT_AGENT_STEPS_LEVEL, parseAgentStepsLevel, type AgentStepsLevel } from "./model";

export const AGENT_STEPS_KEY = "@paseo-bots:agent-steps-level";

const getServerSnapshot = () => DEFAULT_AGENT_STEPS_LEVEL;

/** Device-local preference store for the chat timeline's Agent steps verbosity. */
export class AgentStepsStore {
  private level: AgentStepsLevel;
  private listeners = new Set<() => void>();

  constructor(private readonly storage: DraftStorage) {
    this.level = parseAgentStepsLevel(storage.readItemSync(AGENT_STEPS_KEY));
    storage.subscribe(() => {
      const next = parseAgentStepsLevel(this.storage.readItemSync(AGENT_STEPS_KEY));
      if (next === this.level) return;
      this.level = next;
      this.emit();
    });
  }

  get(): AgentStepsLevel {
    return this.level;
  }

  set(next: AgentStepsLevel): void {
    if (next !== this.level) {
      this.level = next;
      this.emit();
    }
    void this.storage.writeItem(AGENT_STEPS_KEY, next).catch((error: unknown) => {
      this.storage.reportError?.(error);
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

const stores = new WeakMap<DeviceStore, AgentStepsStore>();

export function useAgentStepsLevel(): [AgentStepsLevel, (level: AgentStepsLevel) => void] {
  const storage = useDeviceStorage();
  let store = stores.get(storage);
  if (!store) {
    store = new AgentStepsStore(storage);
    stores.set(storage, store);
  }
  const current = store;
  const subscribe = useCallback((listener: () => void) => current.subscribe(listener), [current]);
  const getSnapshot = useCallback(() => current.get(), [current]);
  const level = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const setLevel = useCallback((next: AgentStepsLevel) => current.set(next), [current]);
  return [level, setLevel];
}
