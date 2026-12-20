import { usePaseo, useSettings } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { AppState, NativeModules, Platform, TurboModuleRegistry } from "react-native";
import { deviceStorage } from "../../../shared/device-storage";
import { DeviceStore } from "../../device-store";
import { readWebStorage } from "../../web";
import { DEFAULT_SEND_BEHAVIOR, parseSendBehavior, type SendBehavior } from "./logic";

// The public plugin API retains one Paseo object per installation across surfaces.
// Each host installation keeps a separate, device-only draft document.
const stores = new WeakMap<object, DeviceStore>();

export function useDeviceStorage(): DeviceStore {
  const paseo = usePaseo();
  const settings = useSettings(deviceStorage);
  const toast = useToast();
  let store = stores.get(paseo);
  if (!store) {
    store = new DeviceStore((key) => key.startsWith("@paseo-bots:") ? readWebStorage(key) : null);
    stores.set(paseo, store);
  }
  const current = store;
  useEffect(() => current.subscribe(() => { const error = current.takeError(); if (error) toast.error(error); }), [current, toast]);
  useEffect(() => { current.update(settings); }, [current, settings]);
  return current;
}

const APP_SETTINGS_KEY = "@paseo:app-settings";
const native = Platform.OS !== "web";
type AsyncStorageModule = { multiGet(keys: string[], callback: (errors: unknown, result: [string, string | null][] | null) => void): void };

// Preserve the existing host preference bridge. Drafts use the separate public
// device settings store above; they never write Paseo's application settings.
function readHostSettings(): Promise<string | null> {
  if (!native) return Promise.resolve(readWebStorage(APP_SETTINGS_KEY));
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(null), 1_000);
    const finish = (value: string | null) => { clearTimeout(timeout); resolve(value); };
    try {
      const storage = (TurboModuleRegistry.get("RNCAsyncStorage") as AsyncStorageModule | null) ?? (NativeModules.RNCAsyncStorage as AsyncStorageModule | undefined);
      if (!storage?.multiGet) finish(null);
      else storage.multiGet([APP_SETTINGS_KEY], (_errors, result) => finish(result?.[0]?.[1] ?? null));
    } catch { finish(null); }
  });
}

let sendBehavior: SendBehavior = native ? DEFAULT_SEND_BEHAVIOR : parseSendBehavior(readWebStorage(APP_SETTINGS_KEY));

interface WindowTarget {
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

const behaviorSubscribers = new Set<() => void>();
let behaviorTimer: ReturnType<typeof setInterval> | null = null;
let behaviorAppSubscription: { remove(): void } | null = null;
let behaviorWindow: WindowTarget | null = null;

function refreshSendBehavior(): void {
  void readHostSettings().then((stored) => {
    const next = parseSendBehavior(stored);
    if (next === sendBehavior) return;
    sendBehavior = next;
    for (const notify of behaviorSubscribers) notify();
  });
}

function onBehaviorWindowChanged(): void {
  refreshSendBehavior();
}

function startBehaviorWatchers(): void {
  if (!native && behaviorTimer === null) behaviorTimer = setInterval(refreshSendBehavior, 5_000);
  if (behaviorAppSubscription === null) behaviorAppSubscription = AppState.addEventListener("change", (state) => state === "active" && refreshSendBehavior());
  if (behaviorWindow === null && !native) {
    const win = (globalThis as { window?: WindowTarget }).window;
    if (win && typeof win.addEventListener === "function") {
      win.addEventListener("storage", onBehaviorWindowChanged);
      win.addEventListener("focus", onBehaviorWindowChanged);
      behaviorWindow = win;
    }
  }
}

function stopBehaviorWatchers(): void {
  if (behaviorTimer !== null) {
    clearInterval(behaviorTimer);
    behaviorTimer = null;
  }
  behaviorAppSubscription?.remove();
  behaviorAppSubscription = null;
  if (behaviorWindow) {
    behaviorWindow.removeEventListener?.("storage", onBehaviorWindowChanged);
    behaviorWindow.removeEventListener?.("focus", onBehaviorWindowChanged);
    behaviorWindow = null;
  }
}

function subscribeSendBehavior(notify: () => void): () => void {
  behaviorSubscribers.add(notify);
  if (behaviorSubscribers.size === 1) startBehaviorWatchers();
  return () => {
    behaviorSubscribers.delete(notify);
    if (behaviorSubscribers.size === 0) stopBehaviorWatchers();
  };
}

/** Follow Paseo's “When the agent is working” preference, including later changes. */
export function useSendBehavior(): SendBehavior {
  const [value, setValue] = useState(sendBehavior);
  useEffect(() => {
    const notify = () => setValue(sendBehavior);
    const unsubscribe = subscribeSendBehavior(notify);
    refreshSendBehavior();
    return unsubscribe;
  }, []);
  return value;
}
