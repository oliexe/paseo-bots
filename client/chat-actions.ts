import type { PluginHostNavigationActions } from "@getpaseo/plugin/client";
import { copyText } from "@getpaseo/plugin/client/ui";
import type { QueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState, type MutableRefObject } from "react";
import { DEFAULT_AUTO_RENAME, DEFAULT_BOT_LIST_UI, type Bot, type BotListUi } from "../shared/bot";
import { autoRenameModelLabel, displayTitle } from "../shared/chat";
import { MAX_CHAT_HIGHLIGHTS, pruneHighlightsForChat } from "../shared/dashboard";
import { chatTranscript } from "../shared/transcript";
import { archiveBotChat } from "./chat-archive";
import type { BotHost, useProviders } from "./data";
import { tr } from "./i18n";
import { surfaceStrings } from "./i18n/surface";
import { errorText } from "./native";
import type { PaseoAgent } from "./paseo";
import { forgetStartedChat } from "./screen-navigation";
import type { BotSettingsState } from "./useBotSettings";
import { fullTimeline } from "./useChat";

type ToastApi = {
  show(message: string, options?: { variant?: "success" | "error" | "info" }): void;
  error(message: string): void;
};

type CommitSettings = (mutate: (values: Extract<BotSettingsState, { status: "ready" }>["values"]) => Extract<BotSettingsState, { status: "ready" }>["values"]) => Promise<boolean>;

/**
 * Optimistic BotListUi state shared by BotsSurface and DashboardScreen:
 * updates immediately on interaction and saves behind via the queued settings commit.
 */
export function useBotListUi(
  settings: BotSettingsState,
  latest: MutableRefObject<BotSettingsState>,
  commit: CommitSettings,
) {
  const [uiOverride, setUiOverride] = useState<BotListUi | null>(null);
  const uiRef = useRef<BotListUi | null>(null);

  const currentUi = useCallback(
    (): BotListUi =>
      uiRef.current ??
      (latest.current.status === "ready" ? latest.current.values.ui : undefined) ??
      DEFAULT_BOT_LIST_UI,
    [latest],
  );

  const updateUi = useCallback(
    (mutate: (current: BotListUi) => BotListUi) => {
      const next = mutate(currentUi());
      uiRef.current = next;
      setUiOverride(next);
      void commit((values) => ({ ...values, ui: uiRef.current ?? next }));
    },
    [commit, currentUi],
  );

  const listUi = uiOverride ?? (settings.status === "ready" ? settings.values.ui : undefined) ?? DEFAULT_BOT_LIST_UI;

  return { listUi, currentUi, updateUi };
}

/** Builds the reversible unpin + highlight-prune callback expected by `archiveBotChat`. */
export function makeArchiveUnpin(
  currentUi: () => BotListUi,
  updateUi: (mutate: (current: BotListUi) => BotListUi) => void,
  botId: string,
  chatId: string,
): () => (() => void) | null {
  return () => {
    const ui = currentUi();
    const pinIndex = ui.pinnedChats.findIndex((pin) => pin.botId === botId && pin.chatId === chatId);
    const highlights = ui.chatHighlights ?? [];
    const highlightIndex = highlights.findIndex((entry) => entry.chatId === chatId);
    const removedHighlight = highlightIndex >= 0 ? highlights[highlightIndex] : undefined;
    if (pinIndex < 0 && !removedHighlight) return null;
    updateUi((current) => ({
      ...current,
      pinnedChats:
        pinIndex >= 0
          ? current.pinnedChats.filter((pin) => !(pin.botId === botId && pin.chatId === chatId))
          : current.pinnedChats,
      chatHighlights: removedHighlight ? pruneHighlightsForChat(current.chatHighlights ?? [], chatId) : (current.chatHighlights ?? []),
    }));
    return () => {
      updateUi((current) => {
        let pinnedChats = current.pinnedChats;
        if (pinIndex >= 0 && !pinnedChats.some((pin) => pin.botId === botId && pin.chatId === chatId)) {
          const nextPins = [...pinnedChats];
          nextPins.splice(Math.min(pinIndex, nextPins.length), 0, { botId, chatId });
          pinnedChats = nextPins;
        }
        let chatHighlights = current.chatHighlights ?? [];
        if (removedHighlight && !chatHighlights.some((entry) => entry.chatId === chatId)) {
          const nextHighlights = [...chatHighlights];
          nextHighlights.splice(Math.min(highlightIndex, nextHighlights.length), 0, removedHighlight);
          chatHighlights =
            nextHighlights.length > MAX_CHAT_HIGHLIGHTS
              ? nextHighlights.slice(nextHighlights.length - MAX_CHAT_HIGHLIGHTS)
              : nextHighlights;
        }
        return { ...current, pinnedChats, chatHighlights };
      });
    };
  };
}

/** Copies a chat's full Markdown transcript to the clipboard with localized toast feedback. */
export async function copyChatTranscript({
  bot,
  chat,
  botHost,
  toast,
}: {
  bot: Pick<Bot, "name">;
  chat: Pick<PaseoAgent, "id" | "title">;
  botHost: BotHost;
  toast: ToastApi;
}): Promise<void> {
  if (!botHost.api) {
    toast.error(tr(surfaceStrings, "surface.hostNotConnected"));
    return;
  }
  try {
    const entries = await fullTimeline(botHost.api, chat.id);
    await copyText(chatTranscript({ title: displayTitle(chat.title), botName: bot.name, entries, exportedAt: new Date() }));
    toast.show(tr(surfaceStrings, "surface.transcriptCopied"), { variant: "success" });
  } catch (error) {
    toast.error(tr(surfaceStrings, "surface.transcriptError", { error: errorText(error) }));
  }
}

/** Computes the Auto-rename trailing label shown in chat menus on the local host. */
export function resolveChatAutoRenameLabel({
  bot,
  botHost,
  latest,
  localProviders,
}: {
  bot: Pick<Bot, "provider" | "model">;
  botHost: BotHost;
  latest: MutableRefObject<BotSettingsState>;
  localProviders: ReturnType<typeof useProviders>["data"];
}): string | undefined {
  if (!botHost.isLocal) return undefined;
  return autoRenameModelLabel(
    (latest.current.status === "ready" ? latest.current.values.autoRename : undefined) ?? DEFAULT_AUTO_RENAME,
    localProviders,
    {
      bot,
      defaultLabel: tr(surfaceStrings, "defaults.default"),
      botModelLabel: tr(surfaceStrings, "autoRename.botModel"),
      formatBotModel: (model) => tr(surfaceStrings, "autoRename.botModelValue", { model }),
    },
  );
}

/** Auto-renames a local chat using the configured summary model and invalidates its chat list. */
export async function runAutoRenameChat({
  bot,
  chat,
  botHost,
  suggestTitle,
  renameChat,
  queryClient,
  toast,
}: {
  bot: Pick<Bot, "id">;
  chat: Pick<PaseoAgent, "id">;
  botHost: BotHost;
  suggestTitle(input: { agentId: string }): Promise<{ title: string }>;
  renameChat(input: { agentId: string; title: string }): Promise<unknown>;
  queryClient: QueryClient;
  toast: ToastApi;
}): Promise<void> {
  try {
    const { title } = await suggestTitle({ agentId: chat.id });
    await renameChat({ agentId: chat.id, title });
    await queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats", botHost.key, bot.id] });
    toast.show(tr(surfaceStrings, "surface.autoRenamed", { title }), { variant: "success" });
  } catch (error) {
    toast.error(tr(surfaceStrings, "surface.autoRenameError", { error: errorText(error) }));
  }
}

/** Archives a bot chat, unpinning it reversibly and forgetting any cached draft route. */
export function archiveChatAction({
  bot,
  botHost,
  localHostId,
  chatId,
  queryClient,
  currentUi,
  updateUi,
  onTransition,
  toast,
}: {
  bot: Pick<Bot, "id">;
  botHost: BotHost;
  localHostId: string;
  chatId: string;
  queryClient: QueryClient;
  currentUi: () => BotListUi;
  updateUi: (mutate: (current: BotListUi) => BotListUi) => void;
  onTransition(): void;
  toast: ToastApi;
}): void {
  if (!botHost.api) {
    toast.error(tr(surfaceStrings, "surface.hostNotConnected"));
    return;
  }
  archiveBotChat({
    api: botHost.api,
    hostKey: botHost.key,
    botId: bot.id,
    chatId,
    queryClient,
    unpin: makeArchiveUnpin(currentUi, updateUi, bot.id, chatId),
    forgetDraft: () => {
      forgetStartedChat(localHostId, chatId);
      if (botHost.key !== localHostId) forgetStartedChat(botHost.key, chatId);
    },
    onTransition,
    onBackgroundError: (error) => {
      toast.error(tr(surfaceStrings, "surface.archiveError", { error: errorText(error) }));
    },
  });
}

/** Helper for opening a chat in Paseo's own agent view when available. */
export function openInPaseoAction(
  navigation: PluginHostNavigationActions | undefined,
  botHost: BotHost,
  chatId: string,
): (() => void) | undefined {
  const openAgent = navigation?.openAgent;
  return openAgent && botHost.online ? () => openAgent({ agentId: chatId, serverId: botHost.key }) : undefined;
}
