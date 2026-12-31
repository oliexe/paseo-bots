import { usePaseo, useSettings } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { AppState, NativeModules, Platform, TurboModuleRegistry } from "react-native";
import { deviceStorage } from "../../../shared/device-storage";
import { DeviceStore } from "../../device-store";
import { readWebStorage } from "../../web";
import { DEFAULT_SEND_BEHAVIOR, DEFAULT_SEND_SHORTCUT, parseSendBehavior, parseSendShortcut, type SendBehavior, type SendShortcut } from "./logic";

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
let sendShortcut: SendShortcut = native ? DEFAULT_SEND_SHORTCUT : parseSendShortcut(readWebStorage(APP_SETTINGS_KEY));

interface WindowTarget {
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

const hostSettingSubscribers = new Set<() => void>();
let hostSettingTimer: ReturnType<typeof setInterval> | null = null;
let hostSettingAppSubscription: { remove(): void } | null = null;
let hostSettingWindow: WindowTarget | null = null;

/** Re-reads Paseo's host app settings and notifies when either send preference changed. */
function refreshHostSettings(): void {
  void readHostSettings().then((stored) => {
    const nextBehavior = parseSendBehavior(stored);
    const nextShortcut = parseSendShortcut(stored);
    if (nextBehavior === sendBehavior && nextShortcut === sendShortcut) return;
    sendBehavior = nextBehavior;
    sendShortcut = nextShortcut;
    for (const notify of hostSettingSubscribers) notify();
  });
}

function onHostSettingsChanged(): void {
  refreshHostSettings();
}

function startHostSettingWatchers(): void {
  if (!native && hostSettingTimer === null) hostSettingTimer = setInterval(refreshHostSettings, 5_000);
  if (hostSettingAppSubscription === null) hostSettingAppSubscription = AppState.addEventListener("change", (state) => state === "active" && refreshHostSettings());
  if (hostSettingWindow === null && !native) {
    const win = (globalThis as { window?: WindowTarget }).window;
    if (win && typeof win.addEventListener === "function") {
      win.addEventListener("storage", onHostSettingsChanged);
      win.addEventListener("focus", onHostSettingsChanged);
      hostSettingWindow = win;
    }
  }
}

function stopHostSettingWatchers(): void {
  if (hostSettingTimer !== null) {
    clearInterval(hostSettingTimer);
    hostSettingTimer = null;
  }
  hostSettingAppSubscription?.remove();
  hostSettingAppSubscription = null;
  if (hostSettingWindow) {
    hostSettingWindow.removeEventListener?.("storage", onHostSettingsChanged);
    hostSettingWindow.removeEventListener?.("focus", onHostSettingsChanged);
    hostSettingWindow = null;
  }
}

function subscribeHostSettings(notify: () => void): () => void {
  hostSettingSubscribers.add(notify);
  if (hostSettingSubscribers.size === 1) startHostSettingWatchers();
  return () => {
    hostSettingSubscribers.delete(notify);
    if (hostSettingSubscribers.size === 0) stopHostSettingWatchers();
  };
}

/** Follows Paseo's host app settings that the composer mirrors, including later changes. */
function useHostSetting<T>(read: () => T): T {
  const [value, setValue] = useState(read);
  useEffect(() => {
    const notify = () => setValue(read());
    const unsubscribe = subscribeHostSettings(notify);
    refreshHostSettings();
    return unsubscribe;
  }, []);
  return value;
}

/** Follow Paseo's “When the agent is working” preference, including later changes. */
export function useSendBehavior(): SendBehavior {
  return useHostSetting(() => sendBehavior);
}

/** Follow Paseo's “Send shortcut” preference, including later changes. */
export function useSendShortcut(): SendShortcut {
  return useHostSetting(() => sendShortcut);
}
