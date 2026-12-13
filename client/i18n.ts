import { defineTranslations, useTranslation, type PluginI18n, type PluginTranslations } from "@getpaseo/plugin/client";

/**
 * The plugin's UI text follows Paseo's app language. Each area of the UI keeps its
 * strings in its own module under client/i18n/ (English plus translations), made
 * with `defineStrings`, and reads them with `useStrings` in components or `tr`
 * elsewhere (menus built in callbacks, toasts).
 *
 * Paseo's `useTranslation` only works inside a surface the plugin contributed, so
 * until the host hands over its i18n runtime (tests, previews) the English text is
 * used as is.
 */

type Resource = Parameters<typeof defineTranslations>[0]["resources"]["en"];
type Messages = PluginTranslations<Resource>;
type Translate = (key: string, options?: Record<string, unknown>) => string;

/** Languages the plugin ships besides English; Paseo falls back to English for the rest. */
export const PLUGIN_LOCALES = ["zh-CN"] as const;

let runtime: PluginI18n | null = null;

/** Called once from contribute(): from then on text resolves in the app's language. */
export function setPluginI18n(i18n: PluginI18n | null | undefined): void {
  runtime = i18n ?? null;
}

/** Reads an SDK export; tests replace the SDK with partial mocks, where reading a missing export throws. */
function sdk<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** `defineTranslations`, or a stand-in holding the same resources when the SDK is mocked away. */
export const defineStrings: typeof defineTranslations = (definition) => {
  const define = sdk(() => defineTranslations);
  if (typeof define === "function") return define(definition);
  return { resources: definition.resources, message: () => { throw new Error("Plugin messages need Paseo's runtime"); } } as unknown as ReturnType<typeof defineTranslations<typeof definition.resources.en>>;
};

function lookup(resource: unknown, key: string): string | undefined {
  let value: unknown = resource;
  for (const part of key.split(".")) {
    if (!value || typeof value !== "object") return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return typeof value === "string" ? value : undefined;
}

/** English with i18next's {{name}} interpolation and _one/_other plurals, for when Paseo's runtime isn't there. */
function english(messages: Messages, key: string, options?: Record<string, unknown>): string {
  const count = typeof options?.count === "number" ? options.count : undefined;
  const plural = count === undefined ? undefined : lookup(messages.resources.en, `${key}_${count === 1 ? "one" : "other"}`);
  const text = plural ?? lookup(messages.resources.en, key) ?? lookup(messages.resources.en, `${key}_other`) ?? key;
  return text.replace(/{{-?\s*([^},\s]+)[^}]*}}/g, (match, name: string) => (options && name in options ? String(options[name]) : match));
}

/** `t` for one strings module, re-rendering when the app language changes. */
export function useStrings<Resource extends Parameters<typeof defineTranslations>[0]["resources"]["en"]>(messages: PluginTranslations<Resource>) {
  // The runtime is set before any surface renders and never cleared while one is mounted,
  // so the branch is fixed for the life of the process and the hook order stays stable.
  if (runtime) return useTranslation(messages).t;
  return ((key: string, options?: Record<string, unknown>) => english(messages as unknown as Messages, key, options)) as ReturnType<typeof useTranslation<Resource>>["t"];
}

/** Text outside React (menu entries built in a callback, toasts): resolved in the current app language. */
export function tr<Resource extends Parameters<typeof defineTranslations>[0]["resources"]["en"]>(
  messages: PluginTranslations<Resource>,
  ...args: Parameters<ReturnType<typeof useTranslation<Resource>>["t"]>
): string {
  const [key, options] = args as unknown as [string, Record<string, unknown> | undefined];
  if (runtime) return (runtime.t as unknown as (m: Messages, k: string, o?: Record<string, unknown>) => string)(messages as unknown as Messages, key, options);
  return english(messages as unknown as Messages, key, options);
}

export type { Translate };
