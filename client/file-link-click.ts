import { isFileProtocolHref, parseChatFileLink, type ParsedChatFileLink } from "../shared/file-link";

export const CUSTOM_CHAT_TEST_ID = "bots-custom-chat";
export const NATIVE_CHAT_TEST_ID = "bots-paseo-chat";

export type FileLinkNode = {
  getAttribute(name: "href"): string | null;
  closest?(selector: string): FileLinkNode | null;
  parentElement?: FileLinkNode | null;
};

export type FileLinkEvent = {
  preventDefault(): void;
  stopPropagation(): void;
  isTrusted?: boolean;
  defaultPrevented?: boolean;
  button?: number;
  shiftKey?: boolean;
  altKey?: boolean;
  target: FileLinkNode | null;
};

export type ActiveChatFileContext = {
  workspaceId: string;
  cwd: string;
  serverId: string;
};

export type WorkspaceLayoutHandle = {
  open(target: { panelId: string; params: Record<string, string | number | undefined> }): unknown;
  explorer?: { show?(): void };
};

export type FileLinkActions = {
  getLayout(workspaceId: string): WorkspaceLayoutHandle | null;
  openWorkspace?: (input: { workspaceId: string; serverId: string }) => void;
  toast: { error(message: string): void };
  cannotOpen: string;
  formatError?(error: unknown): string;
};

type CustomChatLinkMatch = {
  href: string;
  parsed: ParsedChatFileLink | null;
};

function findCustomChatLink(
  paneEl: { contains?: (node: unknown) => boolean } | null,
  target: FileLinkNode | null,
  ctx: ActiveChatFileContext | null,
): CustomChatLinkMatch | null {
  if (!paneEl?.contains?.(target)) return null;
  const anchor = (target?.closest ? target : target?.parentElement)?.closest?.("a[href]");
  if (!anchor) return null;
  if (anchor.closest?.(`[data-testid="${NATIVE_CHAT_TEST_ID}"]`)) return null;
  if (!anchor.closest?.(`[data-testid="${CUSTOM_CHAT_TEST_ID}"]`)) return null;
  const href = anchor.getAttribute("href") ?? "";
  if (isFileProtocolHref(href)) {
    return { href, parsed: ctx ? parseChatFileLink(href, ctx.cwd) : null };
  }
  const parsed = ctx ? parseChatFileLink(href, ctx.cwd) : null;
  return parsed ? { href, parsed } : null;
}

/** Creates capture-phase DOM handlers for workspace links inside the custom Bots chat view only. */
export function createCustomChatLinkHandlers(deps: {
  getPane(): unknown;
  getContext(): ActiveChatFileContext | null;
  getActions(): FileLinkActions;
}) {
  const matchEvent = (event: FileLinkEvent) =>
    findCustomChatLink(
      deps.getPane() as { contains?: (node: unknown) => boolean } | null,
      event.target,
      deps.getContext(),
    );

  const blockDefault = (event: FileLinkEvent) => {
    if (!matchEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const onClick = (event: FileLinkEvent) => {
    const match = matchEvent(event);
    if (!match) return;
    const prevented = event.defaultPrevented === true;
    event.preventDefault();
    event.stopPropagation();
    if (prevented || event.isTrusted === false || (event.button !== undefined && event.button !== 0) || event.shiftKey || event.altKey) {
      return;
    }
    const ctx = deps.getContext();
    const { getLayout, openWorkspace, toast, cannotOpen, formatError } = deps.getActions();
    const layout = ctx && match.parsed && match.parsed.kind !== "unavailable" ? getLayout(ctx.workspaceId) : null;
    if (!ctx || !match.parsed || match.parsed.kind === "unavailable" || !layout) {
      toast.error(cannotOpen);
      return;
    }
    try {
      // A file outside the workspace opens by its absolute path, like a link in Paseo's own chat.
      if (match.parsed.kind === "file" || match.parsed.kind === "outside-file") {
        const { path, lineStart, lineEnd } = match.parsed;
        layout.open({
          panelId: "paseo/file",
          params: { path, ...(lineStart ? { lineStart } : {}), ...(lineEnd ? { lineEnd } : {}) },
        });
      } else {
        layout.open({
          panelId: "paseo/files",
          params: match.parsed.reveal ? { reveal: match.parsed.reveal } : {},
        });
        layout.explorer?.show?.();
      }
      openWorkspace?.({ workspaceId: ctx.workspaceId, serverId: ctx.serverId });
    } catch (error) {
      toast.error(formatError ? formatError(error) : (error instanceof Error ? error.message : String(error)));
    }
  };

  return { onClick, blockDefault };
}
