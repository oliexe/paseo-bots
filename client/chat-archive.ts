import type { QueryClient } from "@tanstack/react-query";
import type { BotChat } from "./chat-directory";
import type { PaseoApi } from "./paseo";

/** Chats whose archive RPC is currently in flight, scoped by `${hostKey}\0${chatId}`. */
const pendingArchives = new Set<string>();

function archiveKey(hostKey: string, chatId: string): string {
  return `${hostKey}\0${chatId}`;
}

export function isChatArchiving(hostKey: string, chatId: string): boolean {
  return pendingArchives.has(archiveKey(hostKey, chatId));
}

function markChatArchiving(hostKey: string, chatId: string): boolean {
  const key = archiveKey(hostKey, chatId);
  if (pendingArchives.has(key)) return false;
  pendingArchives.add(key);
  return true;
}

function clearChatArchiving(hostKey: string, chatId: string): void {
  pendingArchives.delete(archiveKey(hostKey, chatId));
}

export interface ArchiveBotChatOptions {
  api: PaseoApi;
  hostKey: string;
  botId: string;
  chatId: string;
  queryClient: QueryClient;
  /** Runs synchronously right after optimistic cache removal (0ms UI transition). */
  onTransition(): void;
  /** Removes a pinned entry synchronously and returns a rollback closure (or null if not pinned). */
  unpin?(): (() => void) | null;
  /** Clears cached draft-to-chat mapping so remounting the originating draft won't reopen the archived chat. */
  forgetDraft?(): void;
  /** Called when the background archive fails, after cache and pin rollback complete. */
  onBackgroundError(error: unknown): void;
}

/**
 * Transitions the UI and removes the chat from sidebar caches immediately, then
 * executes `archive()` in the background so `/clear` and `Archive` never stall
 * or flash an in-stream "This agent is archived" banner before unmount.
 */
export function archiveBotChat({
  api,
  hostKey,
  botId,
  chatId,
  queryClient,
  onTransition,
  unpin,
  forgetDraft,
  onBackgroundError,
}: ArchiveBotChatOptions): void {
  if (!markChatArchiving(hostKey, chatId)) {
    onTransition();
    return;
  }

  const chatsKey = ["paseo-bots", "chats", hostKey, botId] as const;
  const previousChats = queryClient.getQueryData<BotChat[]>(chatsKey);
  const removedIndex = previousChats?.findIndex((entry) => entry.id === chatId) ?? -1;
  const removedChat = removedIndex >= 0 ? previousChats![removedIndex] : undefined;

  void queryClient.cancelQueries({ queryKey: chatsKey });
  queryClient.setQueryData<BotChat[]>(chatsKey, (current) =>
    current ? current.filter((entry) => entry.id !== chatId) : current,
  );

  const restorePin = unpin?.() ?? null;
  forgetDraft?.();
  onTransition();

  void api.agents
    .ref(chatId)
    .archive()
    .then(
      () => {
        clearChatArchiving(hostKey, chatId);
        void queryClient.invalidateQueries({ queryKey: chatsKey });
        void queryClient.invalidateQueries({ queryKey: ["paseo-bots", "subagents", hostKey, chatId] });
      },
      (error: unknown) => {
        clearChatArchiving(hostKey, chatId);
        if (removedChat) {
          queryClient.setQueryData<BotChat[]>(chatsKey, (current) => {
            if (!current || current.some((entry) => entry.id === chatId)) return current;
            const next = [...current];
            next.splice(Math.min(removedIndex, next.length), 0, removedChat);
            return next;
          });
        }
        restorePin?.();
        void queryClient.invalidateQueries({ queryKey: chatsKey });
        onBackgroundError(error);
      },
    );
}
