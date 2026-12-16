import * as pluginClient from "@getpaseo/plugin/client";

export const COMPOSER_ACTION_SCOPE = "chat-composer";

export const COMPOSER_ACTIONS = {
  modelToggle: "composer.model-toggle",
  effortCycle: "composer.effort-cycle",
  modeCycle: "composer.mode-cycle",
} as const;

type ActionScopeHook = (name: string, options?: { active?: boolean }) => unknown;
type ActionHandlerHook = (
  action: string,
  handler: () => void,
  options?: { enabled?: boolean; scope?: unknown },
) => void;

const clientExports = pluginClient as {
  useActionScope?: ActionScopeHook;
  useActionHandler?: ActionHandlerHook;
};

function optionalClientExport<T>(name: keyof typeof clientExports): T | undefined {
  try {
    return clientExports[name] as T | undefined;
  } catch {
    return undefined;
  }
}

const rawUseActionScope = optionalClientExport<ActionScopeHook>("useActionScope");
const rawUseActionHandler = optionalClientExport<ActionHandlerHook>("useActionHandler");

export const hasPluginShortcuts =
  typeof rawUseActionScope === "function" && typeof rawUseActionHandler === "function";

/** Feature-detected wrapper so Paseo hosts older than action-scopes never throw. */
export function useBotActionScope(name: string, options?: { active?: boolean }): unknown {
  return rawUseActionScope ? rawUseActionScope(name, options) : null;
}

/** Feature-detected wrapper for `useActionHandler`. */
export function useBotActionHandler(
  action: string,
  handler: () => void,
  options?: { enabled?: boolean; scope?: unknown },
): void {
  if (rawUseActionHandler) rawUseActionHandler(action, handler, options);
}
