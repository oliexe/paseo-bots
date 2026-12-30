import type { PluginTheme } from "@getpaseo/plugin";
import type { PaseoAgent } from "./paseo";
import type { PluginHostNavigationActions, PluginOpenScreenInput, PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { AgentChat, copyText, Icon, SettingsAction, SettingsCard, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { ActivityIndicator, BackHandler, Dimensions, type LayoutRectangle, Platform, Pressable, Text, View } from "react-native";
import { randomSeed } from "../shared/avatar";
import { applyDefaults, DEFAULT_AUTO_RENAME, DEFAULT_BOT_DEFAULTS, DEFAULT_BOT_LIST_UI, defaultModel, EMPTY_LIBRARY, newBotId, newGroupId, presetFromBot, pushHistory, type Bot, type BotGroup, type BotListUi, type Library } from "../shared/bot";
import { revealBot, saveTeam, teamTabs, withoutBot } from "../shared/groups";
import { addImportedBots } from "../shared/library";
import { autoRenameModelLabel, chatSettingsDrift, displayTitle, formatProviderModel, startBotChat, syncBotWorkspaceTitle } from "../shared/chat";
import { expandProviderSnapshotEntries } from "../shared/provider-snapshot";
import { applyStoredOrdering, moveKey, reorderBotKeys } from "../shared/sidebar";
import { chatTranscript } from "../shared/transcript";
import { chatCapabilitiesRpc, chatConfigureRpc, chatRenameRpc, chatSuggestTitleRpc, chatSwitchProviderRpc, ensureBotHomeRpc, MAX_CHAT_TITLE_CHARS, mountRpc, exportBotRpc, importBotRpc, importTeamRpc, systemPromptRpc } from "../shared/rpc";
import { botFromPreset, newBot } from "../shared/templates";
import { AvatarTheme } from "./Avatar";
import { AutoRenameDialog, botMenuEntries, chatMenuEntries, ExportDialog, NewBotDialog, RenameDialog } from "./BotDialogs";
import { BotRail } from "./BotRail";
import { BotSidebar, type ChatMenuContext, type MenuSource, type Selection } from "./BotSidebar";
import { ChatPane, type ChatDriftNotice, type OutgoingMessage } from "./ChatPane";
import { getPluginClient, playAudioDataUrl } from "./plugin-client";
import { useAgentProfiles, useBotHost, useChatInvalidation, useHostResolver, useProviderControls, useProviders, type BotHost, type LocalHost } from "./data";
import { archiveBotChat } from "./chat-archive";
import { takeIntent } from "./intent";
import { LibraryView } from "./library/LibraryView";
import { LibraryNavigation, type LibraryTarget } from "./navigation";
import { chatScreen, chatSelectionKey, libraryScreen as libraryRoute, libraryTarget, routesChatSelection, startedChat, rememberStartedChat, forgetStartedChat, claimAutomaticChat, retryAutomaticChat, parentScreen, teamMapScreen, hasNavigated, type BotScreen } from "./screen-navigation";
import { Splash } from "./Splash";
import { useStrings } from "./i18n";
import { surfaceStrings } from "./i18n/surface";
import { TeamMap } from "./teams/TeamMap";
import { TeamSheet } from "./teams/TeamSheet";
import { TeamFileDialog } from "./teams/TeamFileDialog";
import { TeamTabsRow, TeamTabSwitcher } from "./teams/TeamTabs";
import { ResizeHandle, SlideOver } from "./ui/Columns";
import { hasTouchScreen, webViewportWidth } from "./web";
import { readCachedSurfaceWidth, rememberSurfaceWidth } from "./surface-width";
import { fitColumns, isStacked, isTouchLayout, RAIL_WIDTH, resolveSidebarDragEnd, SIDEBAR_COLLAPSE_THRESHOLD, SIDEBAR_EXPAND_THRESHOLD, sidebarMaxWidth } from "../shared/layout";
import { confirmDialog, errorText, nativeTokens } from "./native";
import { measureAnchor, MenuProvider, useMenu } from "./ui/Menu";
import { useTooltipTheme } from "./ui/Tooltip";
import { homeIndicatorInset, useKeyboardHeight } from "./keyboard";
import { newMessageId } from "./sent-attachments";
import { BotPanel, botSectionTitle, type SectionId } from "./panel/BotPanel";
import { useBotSettings } from "./useBotSettings";
import { fullTimeline, useChat } from "./useChat";
import { useChatSeen } from "./useChatSeen";
import { newUuid } from "../shared/uuid";
import { ui, useTypeScale } from "./typography";
import { mergeBotEdit, type BotEdit } from "../shared/bot-edits";
import { useSurfaceVisibility } from "./useSurfaceVisibility";
import { useDeviceStorage } from "./chat/composer/storage";
import { forkHistory } from "./chat/stream/fork";
import { useDraftStore } from "./chat/composer/drafts";
import { applyDraftOverrideToBot, mergeDraftOverride, type ChatConfigPatch, type ChatControlOverride, type PickerAgentProfile, type ProviderOptionControl, type StagedProviderSwitch } from "./chat/composer/controls-logic";
import { readRememberedBotSelection, writeRememberedBotSelection } from "./chat/composer/preferences";
import { composerDraftKey, type ClientSlashCommandKind } from "./chat/composer/logic";
import { beginDraftCreation, startChatForAttachment } from "./chat/composer/draft-creation";
import { createCustomChatLinkHandlers, type ActiveChatFileContext, type FileLinkEvent } from "./file-link-click";

type Colors = PluginTheme["colors"];

const SETUP_PROMPT =
  "Let's set you up. Interview me one short question at a time about what I want from you, how I like to work, and what you should never do. " +
  "Then propose standing instructions for yourself and a starting MEMORY.md. Write the memory file once I confirm, and give me the instructions to paste into your Soul settings.";

/** Autosave delay after the last edit in the settings panel. */
const SAVE_DELAY_MS = 600;

// A draft's new chat may mount on a fresh screen. Hand off the request once,
// without persisting the temporary view in navigation history or device settings.
let pendingNativeChat: string | null = null;

interface BotsSurfaceProps extends Omit<PluginScreenProps, "openScreen"> {
  screen?: BotScreen;
  openScreen?(input: PluginOpenScreenInput): void;
}

function currentViewportWidth(): number | null {
  const webWidth = webViewportWidth();
  if (webWidth !== null) return webWidth;
  const nativeWidth = Dimensions?.get?.("window")?.width;
  return typeof nativeWidth === "number" && nativeWidth > 0 ? nativeWidth : null;
}

export function BotsSurface(props: BotsSurfaceProps) {
  const { colors } = props.theme;
  useTooltipTheme(colors);
  // Narrow surfaces stack like phones; the width decides, so the first frame waits for it.
  // Reusing the last measured width for the same viewport avoids a blank flash across route switches.
  const [width, setWidth] = useState(() => readCachedSurfaceWidth(currentViewportWidth()));
  const stacked = isStacked(props.layout.compact, width);
  const layout = useMemo(() => ({ ...props.layout, compact: stacked }), [props.layout, stacked]);
  const ready = props.layout.compact || width > 0;
  return (
    <View
      style={{ flex: 1, backgroundColor: colors.surface0 }}
      onLayout={(event) => {
        const measured = event.nativeEvent.layout.width;
        if (measured <= 0) return;
        rememberSurfaceWidth(measured, currentViewportWidth());
        setWidth((current) => (current === measured ? current : measured));
      }}
    >
      {ready ? (
        <MenuProvider colors={colors} compact={stacked}>
          <AvatarTheme dark={nativeTokens(colors).dark}>
            <BotsSurfaceContent {...props} layout={layout} hostCompact={props.layout.compact} measuredWidth={width} />
          </AvatarTheme>
        </MenuProvider>
      ) : null}
    </View>
  );
}


function BotsSurfaceContent({ theme, layout, host, navigation, params, screen = "bots", openScreen, hostCompact, measuredWidth }: BotsSurfaceProps & { hostCompact: boolean; measuredWidth: number }) {
  const { colors } = theme;
  const { settings, latest, commit } = useBotSettings();
  const toast = useToast();
  const t = useStrings(surfaceStrings);
  const menu = useMenu();
  const surfaceVisibility = useSurfaceVisibility();
  const queryClient = useQueryClient();
  const localHost: LocalHost = useMemo(() => ({ id: host.id, label: host.label }), [host.id, host.label]);
  const localProviders = useProviders(useBotHost(null, localHost));
  const resolveHost = useHostResolver(localHost);
  const exportBot = useRpc(exportBotRpc);
  const importBot = useRpc(importBotRpc);
  const importTeam = useRpc(importTeamRpc);

  const routed = routesChatSelection(layout.compact, !!openScreen);
  /** Paseo's header can't lead up from here: it shows Close on wider surfaces, and a restored page has no Back history. */
  const ownBack = routed && screen !== "bots" && (!hostCompact || !hasNavigated());
  const device = useDeviceStorage();
  const viewKey = "@paseo-bots:native-chat";
  const nativeChat = useSyncExternalStore(
    (listener) => device.subscribe(listener),
    () => device.readItemSync(viewKey) === "true",
    () => false,
  );
  const sidebarKey = "@paseo-bots:sidebar-collapsed";
  const sidebarCollapsed = useSyncExternalStore(
    (listener) => device.subscribe(listener),
    () => device.readItemSync(sidebarKey) === "true",
    () => false,
  );
  const sidebarOpen = !sidebarCollapsed;
  const setSidebarOpen = (open: boolean) => {
    void device.writeItem(sidebarKey, String(!open)).catch((error) => device.reportError(error));
  };
  const initialSelection = (): Selection | null => params.botId ? { botId: params.botId, chatId: params.chatId || startedChat(host.id, params.draftId), forkId: params.forkId, ...(params.prompt ? { prompt: params.prompt, title: params.chatTitle } : {}) } : null;
  const initialPanel = () => ({ open: screen === "bot-settings" || screen === "bot-section" || (!layout.compact && params.panel === "open"), section: botSectionTitle(params.section) ? params.section as SectionId : null });
  const [selection, setSelection] = useState<Selection | null>(initialSelection);
  /** The workspace a /clear came from, kept for the draft that replaces the archived chat. */
  const reusedWorkspace = useRef<{ botId: string; workspaceId: string } | null>(null);
  const selectionKey = chatSelectionKey(host.id, selection, selection?.forkId ?? params.draftId);
  const selectionRef = useRef(selectionKey);
  selectionRef.current = selectionKey;
  const [panel, setPanel] = useState<{ open: boolean; section: SectionId | null }>(initialPanel);
  const [panelVersion, setPanelVersion] = useState(0);
  const [creating, setCreating] = useState(false);
  /** The team map replaces the chat pane while open. */
  const [teamMap, setTeamMap] = useState(screen === "bot-teams");
  const [editingTeam, setEditingTeam] = useState<BotGroup | "new" | null>(null);
  const [teamFile, setTeamFile] = useState(false);
  /** Skills & Tools replaces the bot list and chat while open; `target` is its page (null: the list, on compact). */
  const [libraryView, setLibraryView] = useState<{ target: LibraryTarget | null } | null>(() => screen === "bot-library" || screen === "bot-library-item" ? { target: libraryTarget(params) } : null);
  const routeKey = JSON.stringify([screen, params, layout.compact]);
  const previousRoute = useRef(routeKey);
  useEffect(() => {
    if (previousRoute.current === routeKey) return;
    previousRoute.current = routeKey;
    setSelection(initialSelection());
    setPanel(initialPanel());
    setTeamMap(screen === "bot-teams");
    setLibraryView(screen === "bot-library" || screen === "bot-library-item" ? { target: libraryTarget(params) } : null);
  }, [routeKey]);
  const [renaming, setRenaming] = useState<Bot | null>(null);
  const [renamingChat, setRenamingChat] = useState<{ bot: Bot; chat: PaseoAgent } | null>(null);
  const renameChat = useRpc(chatRenameRpc);
  const suggestTitle = useRpc(chatSuggestTitleRpc);
  const [autoRenameSettings, setAutoRenameSettings] = useState(false);
  const [exporting, setExporting] = useState<Bot | null>(null);
  const [drafts, setDrafts] = useState<Record<string, BotEdit>>({});
  const rawBots = settings.status === "ready"
    ? settings.values.bots.map((bot) => drafts[bot.id] ? mergeBotEdit(bot, drafts[bot.id]!) : bot)
    : [];
  const selectedBot = selection ? rawBots.find((bot) => bot.id === selection.botId) : undefined;
  const selectedHost = useBotHost(selectedBot?.hostId ?? null, localHost);
  const canEmbed = selectedHost.online && typeof AgentChat === "function";
  const chatKey = selectedBot && selection?.chatId ? chatSelectionKey(selectedHost.key, selection) : null;
  const [temporaryNativeChat, setTemporaryNativeChat] = useState<string | null>(null);
  const isTemporaryNative = chatKey !== null && (temporaryNativeChat === chatKey || pendingNativeChat === chatKey);
  useEffect(() => {
    if (pendingNativeChat === chatKey) pendingNativeChat = null;
    setTemporaryNativeChat(isTemporaryNative && !nativeChat ? chatKey : null);
  }, [chatKey, nativeChat, isTemporaryNative]);
  const effectiveNativeChat = nativeChat || isTemporaryNative;
  const useNative = effectiveNativeChat && canEmbed && surfaceVisibility.visible && !!chatKey;
  // List state (collapsed groups, pins, order, display options) applies at once and saves behind.
  const [uiOverride, setUiOverride] = useState<BotListUi | null>(null);
  const [botOrderOverride, setBotOrderOverride] = useState<{ scope: string | null; ids: string[] } | null>(null);
  const uiRef = useRef<BotListUi | null>(null);
  const paneRef = useRef<View>(null);
  const activeChatFileRef = useRef<ActiveChatFileContext | null>(null);
  const fileActionRef = useRef({ openWorkspace: navigation?.openWorkspace, toast, cannotOpen: t("surface.cannotOpenFile") });
  fileActionRef.current = { openWorkspace: navigation?.openWorkspace, toast, cannotOpen: t("surface.cannotOpenFile") };

  useEffect(() => {
    const doc = (globalThis as { document?: { addEventListener(type: string, fn: (event: FileLinkEvent) => void, capture: boolean): void; removeEventListener(type: string, fn: (event: FileLinkEvent) => void, capture: boolean): void } }).document;
    if (!doc) return;
    const { onClick, blockDefault } = createCustomChatLinkHandlers({
      getPane: () => paneRef.current,
      getContext: () => activeChatFileRef.current,
      getActions: () => ({
        ...fileActionRef.current,
        formatError: errorText,
        getLayout: (workspaceId) => getPluginClient()?.workspaceLayout?.(workspaceId) ?? null,
      }),
    });
    doc.addEventListener("click", onClick, true);
    doc.addEventListener("auxclick", blockDefault, true);
    doc.addEventListener("dragstart", blockDefault, true);
    return () => {
      doc.removeEventListener("click", onClick, true);
      doc.removeEventListener("auxclick", blockDefault, true);
      doc.removeEventListener("dragstart", blockDefault, true);
    };
  }, []);
  const { height: keyboardHeight, open: keyboardOpen } = useKeyboardHeight();
  /** The home indicator on phones; the keyboard covers it while it's up. */
  const bottomInset = keyboardOpen ? 0 : homeIndicatorInset();
  /** Widths while a resize handle is being dragged; saved to the list UI on release. */
  const [dragWidths, setDragWidths] = useState<{ list?: number; panel?: number }>({});
  // Re-renders the whole surface when platform accessibility text scaling changes.
  const typeVersion = useTypeScale();
  const active = !surfaceVisibility.dormant;
  useChatInvalidation(active);

  // ------------------------------------------------------------ persistence
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const pending = draftsRef.current;
    if (Object.keys(pending).length === 0) return;
    const ok = await commit((values) => {
      let history = values.history;
      const bots = values.bots.map((bot) => {
        const draft = pending[bot.id];
        if (!draft) return bot;
        history = pushHistory(history, bot);
        return { ...mergeBotEdit(bot, draft), updatedAt: new Date().toISOString() };
      });
      return { ...values, bots, history };
    });
    if (ok) {
      const next = { ...draftsRef.current };
      for (const [id, edit] of Object.entries(pending)) if (next[id] === edit) delete next[id];
      draftsRef.current = next;
      setDrafts(next);
    }
  };

  const patchBot = (botId: string, patch: Partial<Bot>) => {
    const current = draftsRef.current;
    const base = current[botId]?.base ?? (latest.current.status === "ready" ? latest.current.values.bots.find((bot) => bot.id === botId) : undefined);
    if (!base) return;
    const next = { ...current, [botId]: { base, patch: { ...current[botId]?.patch, ...patch, updatedAt: new Date().toISOString() } } };
    draftsRef.current = next;
    setDrafts(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  };

  // Save pending edits when the surface closes.
  useEffect(() => () => void flush(), []);

  const currentUi = (): BotListUi =>
    uiRef.current ?? (latest.current.status === "ready" ? latest.current.values.ui : undefined) ?? DEFAULT_BOT_LIST_UI;

  const updateUi = (mutate: (current: BotListUi) => BotListUi) => {
    const next = mutate(currentUi());
    uiRef.current = next;
    setUiOverride(next);
    void commit((values) => ({ ...values, ui: uiRef.current ?? next }));
  };

  /** Shows a bot in the list: its team's tab open, its chats expanded. */
  const showInList = (botId: string) => {
    const groups = latest.current.status === "ready" ? latest.current.values.groups ?? [] : [];
    if (revealBot(currentUi(), botId, groups) !== currentUi()) updateUi((current) => revealBot(current, botId, groups));
  };

  // Paseo's sidebar and links open a bot by route, without `select`. Once per route, so a tab picked afterwards stays.
  const settingsReady = settings.status === "ready";
  const revealedRoute = useRef<string | null>(null);
  useEffect(() => {
    if (!settingsReady || revealedRoute.current === routeKey) return;
    revealedRoute.current = routeKey;
    if (params.botId && rawBots.some((bot) => bot.id === params.botId)) showInList(params.botId);
  }, [routeKey, settingsReady]);

  /** Applies a patch to the saved bot and to any unsaved draft of it, so autosave can't undo it. */
  const updateBot = (botId: string, patch: Partial<Bot>, recordHistory = false) => {
    const current = draftsRef.current;
    if (current[botId]) {
      const next = { ...current, [botId]: { ...current[botId], patch: { ...current[botId].patch, ...patch } } };
      draftsRef.current = next;
      setDrafts(next);
    }
    return commit((values) => {
      const previous = values.bots.find((entry) => entry.id === botId);
      if (!previous) return values;
      return {
        ...values,
        bots: values.bots.map((entry) => (entry.id === botId ? { ...entry, ...patch, updatedAt: new Date().toISOString() } : entry)),
        history: recordHistory ? pushHistory(values.history, previous) : values.history,
      };
    });
  };

  /** Opens Skills & Tools. Unsaved bot edits are saved first so the library sees them. */
  const enterLibrary = (target: LibraryTarget | null) => {
    void flush();
    if (routed) {
      const values = latest.current.status === "ready" ? latest.current.values : null;
      const title = target?.kind === "mcp" ? values?.library?.mcpServers.find((entry) => entry.id === target.id)?.name : undefined;
      openScreen!(libraryRoute(target, title));
      return;
    }
    setLibraryView({ target });
  };

  // One step back through the Bots screen, as Paseo's own screens go back: a settings page to
  // the settings list, then the settings, Skills & Tools (page, then list), and on phones the
  // team map or a chat back to the bot list. Android's Back and the phone swipes use it; with
  // nothing left to step back from, Back leaves the plugin.
  const back = useRef({ panel, compact: layout.compact, selection, teamMap, libraryView });
  back.current = { panel, compact: layout.compact, selection, teamMap, libraryView };
  const goBack = (): boolean => {
    const state = back.current;
    if (state.libraryView) {
      setLibraryView(state.compact && state.libraryView.target ? { target: null } : null);
      return true;
    }
    if (state.panel.open) {
      setPanel(state.panel.section ? { open: true, section: null } : { open: false, section: null });
      return true;
    }
    if (!state.compact) return false;
    if (state.teamMap) {
      setTeamMap(false);
      return true;
    }
    if (state.selection) {
      setSelection(null);
      return true;
    }
    return false;
  };
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;
  useEffect(() => {
    if (Platform.OS !== "android" || routed) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => goBackRef.current());
    return () => subscription.remove();
  }, [routed]);

  // "New bot" from the Command Center opens a fresh Bots screen; only that one consumes it.
  useEffect(() => {
    const intent = takeIntent();
    if (intent?.kind === "new-bot") setCreating(true);
  }, []);

  if (settings.status !== "ready") {
    return (
      <View style={{ flex: 1, padding: 24, gap: 12, backgroundColor: colors.surface0, justifyContent: settings.status === "loading" ? "center" : "flex-start", alignItems: settings.status === "loading" ? "center" : "stretch" }}>
        {settings.status === "loading" ? (
          <ActivityIndicator size="large" color={colors.foregroundMuted} accessibilityLabel={t("surface.loadingBots")} />
        ) : (
          <Text style={{ fontSize: ui(14), color: colors.statusDanger }}>{t("surface.readError", { error: settings.error })}</Text>
        )}
        {settings.status === "invalid" ? (
          <SettingsCard>
            <SettingsAction label={t("surface.resetBots")} hint={t("surface.resetBotsHint")} actionLabel={t("surface.reset")} onPress={() => void confirmDialog({ title: t("surface.resetTitle"), message: t("surface.resetMessage"), confirmLabel: t("surface.resetConfirm"), destructive: true }).then((confirmed) => confirmed && settings.reset())} />
          </SettingsCard>
        ) : null}
      </View>
    );
  }

  const listUi = uiOverride ?? settings.values.ui ?? DEFAULT_BOT_LIST_UI;
  const surfaceWidth = measuredWidth || 1600;
  const panelTarget = panel.open && selection ? (dragWidths.panel ?? listUi.panelWidth) : null;
  const columns = fitColumns(
    surfaceWidth,
    sidebarOpen ? listUi.listWidth : "rail",
    panelTarget,
  );
  const maxListWidth = sidebarMaxWidth(surfaceWidth, panelTarget);
  const liveListWidth = dragWidths.list !== undefined
    ? Math.max(RAIL_WIDTH, Math.min(maxListWidth, dragWidths.list))
    : columns.list;
  const willCollapse = sidebarOpen && dragWidths.list !== undefined && liveListWidth < SIDEBAR_COLLAPSE_THRESHOLD;
  const willExpand = !sidebarOpen && dragWidths.list !== undefined && liveListWidth >= SIDEBAR_EXPAND_THRESHOLD;
  const isTouch = isTouchLayout(layout, hasTouchScreen());
  const commitWidth = (key: "listWidth" | "panelWidth", width: number) => {
    setDragWidths({});
    updateUi((current) => ({ ...current, [key]: Math.round(width) }));
  };
  const allBots = botOrderOverride && botOrderOverride.scope === null
    ? applyStoredOrdering(rawBots, botOrderOverride.ids, (bot) => bot.id)
    : rawBots;
  const library = settings.values.library ?? EMPTY_LIBRARY;
  const rawGroups = settings.values.groups ?? [];
  const groups = botOrderOverride && botOrderOverride.scope !== null
    ? rawGroups.map((group) =>
        group.id === botOrderOverride.scope
          ? { ...group, memberIds: applyStoredOrdering(group.memberIds, botOrderOverride.ids, (id) => id) }
          : group,
      )
    : rawGroups;
  const listed = allBots
    .filter((bot) => listUi.showArchived || !bot.archived)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const archivedCount = allBots.filter((bot) => bot.archived).length;
  const tabs = teamTabs(groups, listed);
  const openTab = tabs.find((tab) => tab.id === listUi.tab) ?? tabs[0] ?? null;

  // ------------------------------------------------------------ actions

  /** Paseo's header names the chat on phones; the pane's toolbar names the bot. */
  const chatHeaderTitle = (next: Selection): string => {
    const bot = allBots.find((entry) => entry.id === next.botId);
    if (!next.chatId) return next.title || t("chat.newChat");
    const chats = bot ? queryClient.getQueryData<PaseoAgent[]>(["paseo-bots", "chats", resolveHost(bot.hostId).key, bot.id]) ?? [] : [];
    const chat = chats.find((entry) => entry.id === next.chatId);
    return chat ? displayTitle(chat.title) : bot?.name || t("common.chat");
  };

  /** Opens a chat, showing its bot in the list: expanded, and its team's tab open. */
  const select = (next: Selection, nextPanel = panel) => {
    const bot = allBots.find((entry) => entry.id === next.botId);
    const pinned = reusedWorkspace.current;
    if (pinned && (next.botId !== pinned.botId || next.chatId !== null)) reusedWorkspace.current = null;
    showInList(next.botId);
    if (routed) {
      // Paseo may retain the previous screen in its back stack.
      if (next.chatId !== selection?.chatId || next.botId !== selection?.botId) setTemporaryNativeChat(null);
      void flush();
      openScreen!(chatScreen(next, layout.compact ? chatHeaderTitle(next) : bot?.name || t("common.chat"), layout.compact ? undefined : nextPanel));
      return;
    }
    void flush();
    setSelection(next);
    setTeamMap(false);
  };

  const openPanel = (bot: Bot, section: SectionId | null) => {
    if (routed) {
      void flush();
      openScreen!({ screenId: section ? "bot-section" : "bot-settings", params: { botId: bot.id, section: section ?? "", title: section ? botSectionTitle(section)! : t("surface.botSettingsTitle", { name: bot.name }) } });
      return;
    }
    if (selection?.botId !== bot.id) select({ botId: bot.id, chatId: null }, { open: true, section });
    setPanel({ open: true, section });
  };

  /** Saves a new bot and opens it with its settings. */
  const addBot = async (bot: Bot, section: SectionId = "identity") => {
    const saved = await commit((values) => ({ ...values, bots: [...values.bots, bot] }));
    if (saved) {
      if (routed) openPanel(bot, section);
      else {
        select({ botId: bot.id, chatId: null }, { open: true, section });
        setPanel({ open: true, section });
      }
    }
  };

  const defaultProvider = () => {
    const ready = (localProviders.data ?? []).filter((entry) => entry.status === "ready");
    return (ready.find((entry) => entry.provider === "claude") ?? ready[0])?.provider ?? "";
  };

  const duplicate = async (bot: Bot) => {
    await flush();
    const { json } = await exportBot({ bot, includeMemory: false });
    const { bot: copy } = await importBot({ botId: newBotId(`${bot.name} copy`), json });
    // Same library items as the original; the copy's own file only carries redacted server settings.
    await addBot({
      ...copy,
      name: `${bot.name} copy`,
      hostId: bot.hostId,
      cwd: bot.cwd,
      alwaysAllow: bot.alwaysAllow,
      skillIds: bot.skillIds,
      mcpServerIds: bot.mcpServerIds,
      avatar: { ...bot.avatar, seed: randomSeed() },
    });
  };

  const remove = async (bot: Bot) => {
    const ok = await commit((values) => ({
      ...values,
      bots: values.bots.filter((entry) => entry.id !== bot.id),
      history: values.history.filter((entry) => entry.botId !== bot.id),
      bookmarks: values.bookmarks?.filter((entry) => entry.botId !== bot.id),
      groups: withoutBot(values.groups ?? [], bot.id, new Date().toISOString()),
    }));
    if (!ok) return;
    if (selection?.botId === bot.id) setSelection(null);
    updateUi((current) => {
      const { [bot.id]: _order, ...chatOrder } = current.chatOrder;
      return {
        ...current,
        collapsed: current.collapsed.filter((id) => id !== bot.id),
        pinnedChats: current.pinnedChats.filter((pin) => pin.botId !== bot.id),
        sidebarBots: current.sidebarBots.filter((id) => id !== bot.id),
        chatOrder,
      };
    });
  };

  /**
   * Moves a bot within its visible run (pinned vs unpinned, or team members excluding the
   * Chief of Staff) while leaving hidden/archived or other-tab bots in place.
   */
  const reorderBots = (botId: string, targetIndex: number) => {
    const shown = openTab?.bots ?? listed;
    const group = openTab?.group;
    if (group) {
      const nextMembers = reorderBotKeys({
        storedOrder: group.memberIds,
        shown,
        botId,
        targetIndex,
        leadId: group.leadId,
      });
      if (!nextMembers) return;
      setBotOrderOverride({ scope: group.id, ids: nextMembers });
      void commit((values) => ({
        ...values,
        groups: (values.groups ?? []).map((entry) =>
          entry.id === group.id
            ? { ...entry, memberIds: applyStoredOrdering(entry.memberIds, nextMembers, (id) => id), updatedAt: new Date().toISOString() }
            : entry,
        ),
      })).finally(() => setBotOrderOverride((current) => (current?.ids === nextMembers ? null : current)));
      return;
    }
    const nextBots = reorderBotKeys({
      storedOrder: settings.values.bots.map((entry) => entry.id),
      shown,
      botId,
      targetIndex,
    });
    if (!nextBots) return;
    setBotOrderOverride({ scope: null, ids: nextBots });
    void commit((values) => ({
      ...values,
      bots: applyStoredOrdering(values.bots, nextBots, (entry) => entry.id),
    })).finally(() => setBotOrderOverride((current) => (current?.ids === nextBots ? null : current)));
  };

  /**
   * Swaps a bot with its neighbour as the list shows it: on a team's tab within the team,
   * whose Chief of Staff stays first; otherwise among the listed bots, where pinned and
   * unpinned bots keep their own runs.
   */
  const moveBot = (bot: Bot, delta: -1 | 1): (() => void) | undefined => {
    const shown = openTab?.bots ?? listed;
    const index = shown.findIndex((entry) => entry.id === bot.id);
    const neighbour = shown[index + delta];
    if (index === -1 || !neighbour) return undefined;
    if (openTab?.group) {
      if (bot.id === openTab.group.leadId || neighbour.id === openTab.group.leadId) return undefined;
    } else if (neighbour.pinned !== bot.pinned) {
      return undefined;
    }
    return () => reorderBots(bot.id, index + delta);
  };

  /** Adds the bot to Paseo's own sidebar, under Bots, or takes it off. */
  const toggleSidebar = (botId: string) =>
    updateUi((current) => ({
      ...current,
      sidebarBots: current.sidebarBots.includes(botId) ? current.sidebarBots.filter((id) => id !== botId) : [...current.sidebarBots, botId],
    }));

  const copy = (text: string, done: string) =>
    void copyText(text)
      .then(() => toast.show(done, { variant: "success" }))
      .catch(() => toast.error(t("surface.unableToCopy")));

  const openBotMenu = (bot: Bot, anchor: LayoutRectangle, source: MenuSource, currentChatId?: string | null) => {
    const botHost = resolveHost(bot.hostId);
    const chats = queryClient.getQueryData<PaseoAgent[]>(["paseo-bots", "chats", botHost.key, bot.id]) ?? [];
    const workspaceId = chats.find((chat) => chat.workspaceId)?.workspaceId;
    const openWorkspace = navigation?.openWorkspace;
    menu.open({
      anchor,
      align: source === "kebab" ? "end" : "start",
      width: 220,
      title: t("menus.botActions"),
      entries: botMenuEntries({
        onArchiveChat: currentChatId && botHost.api
          ? () => archiveChat(bot, botHost, currentChatId, "archive-agent", selectionKey)
          : undefined,
        bot,
        onOpenInPaseo: openWorkspace && workspaceId && botHost.online ? () => openWorkspace({ workspaceId, serverId: botHost.key }) : undefined,
        onOpenSettings: () => openPanel(bot, layout.compact ? null : "identity"),
        onTogglePin: () => void updateBot(bot.id, { pinned: !bot.pinned }),
        inSidebar: listUi.sidebarBots.includes(bot.id),
        onToggleSidebar: () => toggleSidebar(bot.id),
        onMoveUp: moveBot(bot, -1),
        onMoveDown: moveBot(bot, 1),
        onRename: () => setRenaming(bot),
        onDuplicate: () => duplicate(bot).catch((error: unknown) => toast.error(t("surface.duplicateError", { error: errorText(error) }))),
        onExport: () => setExporting(bot),
        onCopyId: () => copy(bot.id, t("surface.botIdCopied")),
        onSaveAsPreset: () =>
          void flush()
            .then(() => commit((values) => ({ ...values, presets: [...(values.presets ?? []), presetFromBot(values.bots.find((entry) => entry.id === bot.id) ?? bot)] })))
            .then((saved) => saved && toast.show(t("surface.savedAsPreset", { name: bot.name }), { variant: "success" })),
        onToggleArchive: async () => {
          if (!bot.archived && !await confirmDialog({
            title: t("menus.archiveBot"),
            message: t("menus.archiveBotMessage", { name: bot.name }),
            confirmLabel: t("menus.archiveBot"),
            cancelLabel: t("common.cancel"),
          })) return;
          await updateBot(bot.id, { archived: !bot.archived });
        },
        onDelete: async () => {
          const confirmed = await confirmDialog({
            title: t("surface.deleteBotTitle"),
            message: t("surface.deleteBotMessage", { name: bot.name }),
            confirmLabel: t("common.delete"),
            cancelLabel: t("common.cancel"),
            destructive: true,
          });
          if (confirmed) await remove(bot);
        },
      }),
    });
  };

  const deleteTeam = async (group: BotGroup) => {
    const confirmed = await confirmDialog({ title: t("surface.deleteTeamTitle"), message: t("surface.deleteTeamMessage", { name: group.name }), confirmLabel: t("common.delete"), cancelLabel: t("common.cancel"), destructive: true });
    if (!confirmed) return false;
    await commit((values) => ({ ...values, groups: (values.groups ?? []).filter((entry) => entry.id !== group.id) }));
    return true;
  };

  const openTeamMenu = (group: BotGroup, anchor: LayoutRectangle) =>
    menu.open({
      anchor,
      align: "end",
      width: 200,
      title: t("menus.teamActions"),
      entries: [
        { label: t("menus.editTeam"), icon: "Pencil", onSelect: () => setEditingTeam(group) },
        { label: t("menus.teamMap"), icon: "Network", onSelect: () => setTeamMap(true) },
        { kind: "separator" },
        { label: t("menus.deleteTeam"), icon: "Trash2", destructive: true, onSelect: () => void deleteTeam(group) },
      ],
    });

  const archiveChat = (
    bot: Bot,
    botHost: BotHost,
    chatId: string,
    mode: ClientSlashCommandKind,
    originSelectionKey: string | null,
    workspaceId?: string | null,
  ) => {
    if (!botHost.api) {
      if (originSelectionKey !== null) throw new Error(t("surface.offline", { host: botHost.label }));
      toast.error(t("surface.hostNotConnected"));
      return;
    }
    const activeSelection = selectionRef.current;
    const shouldTransition =
      originSelectionKey !== null
        ? activeSelection === originSelectionKey
        : selection?.chatId === chatId && activeSelection === selectionKey;
    archiveBotChat({
      api: botHost.api,
      hostKey: botHost.key,
      botId: bot.id,
      chatId,
      queryClient,
      unpin: () => {
        const pins = currentUi().pinnedChats;
        const pinIndex = pins.findIndex((pin) => pin.botId === bot.id && pin.chatId === chatId);
        if (pinIndex < 0) return null;
        updateUi((current) => ({
          ...current,
          pinnedChats: current.pinnedChats.filter((pin) => !(pin.botId === bot.id && pin.chatId === chatId)),
        }));
        return () => {
          updateUi((current) => {
            if (current.pinnedChats.some((pin) => pin.botId === bot.id && pin.chatId === chatId)) return current;
            const next = [...current.pinnedChats];
            next.splice(Math.min(pinIndex, next.length), 0, { botId: bot.id, chatId });
            return { ...current, pinnedChats: next };
          });
        };
      },
      forgetDraft: () => {
        forgetStartedChat(host.id, chatId);
        if (botHost.key !== host.id) forgetStartedChat(botHost.key, chatId);
      },
      onTransition: () => {
        if (!shouldTransition) return;
        if (mode === "replace-agent-with-draft") {
          reusedWorkspace.current = workspaceId ? { botId: bot.id, workspaceId } : null;
          const next: Selection = { botId: bot.id, chatId: null };
          setSelection(next);
          setTeamMap(false);
          if (routed && surfaceVisibility.isVisible()) select(next);
          return;
        }
        setSelection(null);
        if (routed && surfaceVisibility.isVisible()) {
          void flush();
          openScreen!({ screenId: "bots" });
        }
      },
      onBackgroundError: (error) => {
        toast.error(t("surface.archiveError", { error: errorText(error) }));
      },
    });
  };

  const openChatMenu = (bot: Bot, chat: PaseoAgent, anchor: LayoutRectangle, source: MenuSource, context: ChatMenuContext) => {
    const botHost = resolveHost(bot.hostId);
    const move = (delta: -1 | 1) => {
      const order = moveKey(context.siblings, chat.id, delta);
      return order ? () => updateUi((current) => ({ ...current, chatOrder: { ...current.chatOrder, [bot.id]: order } })) : undefined;
    };
    const unpin = (current: BotListUi) => ({ ...current, pinnedChats: current.pinnedChats.filter((pin) => pin.chatId !== chat.id) });
    const openAgent = navigation?.openAgent;
    menu.open({
      anchor,
      align: source === "kebab" ? "end" : "start",
      width: 260,
      title: t("menus.chatActions"),
      entries: chatMenuEntries({
        pinned: context.pinned,
        onCopyPath: () => (chat.cwd ? copy(chat.cwd, t("surface.pathCopied")) : toast.error(t("surface.pathUnavailable"))),
        onCopyId: () => copy(chat.id, t("surface.chatIdCopied")),
        onCopyTranscript: async () => {
          if (!botHost.api) {
            toast.error(t("surface.hostNotConnected"));
            return;
          }
          try {
            const entries = await fullTimeline(botHost.api, chat.id);
            await copyText(chatTranscript({ title: displayTitle(chat.title), botName: bot.name, entries, exportedAt: new Date() }));
            toast.show(t("surface.transcriptCopied"), { variant: "success" });
          } catch (error) {
            toast.error(t("surface.transcriptError", { error: errorText(error) }));
          }
        },
        onTogglePin: () =>
          updateUi((current) =>
            context.pinned ? unpin(current) : { ...current, pinnedChats: [...current.pinnedChats, { botId: bot.id, chatId: chat.id }] },
          ),
        // The plugin renames through its own daemon, so only chats on this host.
        onRename: botHost.isLocal ? () => setRenamingChat({ bot, chat }) : undefined,
        // Same host rule as Rename: this host's plugin writes the title and its daemon renames.
        autoRenameLabel: botHost.isLocal
          ? autoRenameModelLabel(
              (latest.current.status === "ready" ? latest.current.values.autoRename : undefined) ?? DEFAULT_AUTO_RENAME,
              localProviders.data,
              {
                bot,
                defaultLabel: t("defaults.default"),
                botModelLabel: t("autoRename.botModel"),
                formatBotModel: (model) => t("autoRename.botModelValue", { model }),
              },
            )
          : undefined,
        onAutoRename: botHost.isLocal ? async () => {
          try {
            const { title } = await suggestTitle({ agentId: chat.id });
            await renameChat({ agentId: chat.id, title });
            await queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats", botHost.key, bot.id] });
            toast.show(t("surface.autoRenamed", { title }), { variant: "success" });
          } catch (error) {
            toast.error(t("surface.autoRenameError", { error: errorText(error) }));
          }
        } : undefined,
        move: context.pinned || listUi.chatSort !== "manual" ? null : { up: move(-1), down: move(1) },
        onOpenInPaseo: openAgent && botHost.online ? () => openAgent({ agentId: chat.id, serverId: botHost.key }) : undefined,
        onArchive: () => archiveChat(bot, botHost, chat.id, "replace-agent-with-draft", null, chat.workspaceId ?? null),
      }),
    });
  };

  const openPinnedOpenMenu = (anchor: LayoutRectangle) => {
    const choose = (pinnedOpen: BotListUi["pinnedOpen"]) => () => updateUi((current) => ({ ...current, pinnedOpen }));
    menu.open({
      anchor,
      align: "end",
      width: 268,
      title: t("menus.pinnedBotsOpen"),
      entries: [
        { label: t("menus.botsScreen"), icon: "Bot", selected: listUi.pinnedOpen !== "paseo", onSelect: choose("bots") },
        { label: t("menus.paseoChatView"), icon: "MessageSquare", selected: listUi.pinnedOpen === "paseo", onSelect: choose("paseo") },
      ],
    });
  };

  const openDisplayMenu = (anchor: LayoutRectangle) => {
    menu.open({
      anchor,
      align: "end",
      width: 268,
      title: t("common.bots"),
      entries: [
        {
          label: t("menus.archivedBots"),
          trailing: listUi.showArchived ? t("menus.shown") : archivedCount ? t("menus.hiddenCount", { count: archivedCount }) : t("menus.hidden"),
          onSelect: () => updateUi((current) => ({ ...current, showArchived: !current.showArchived })),
        },
        {
          label: t("menus.dashboardInSidebar"),
          trailing: listUi.showDashboard ? t("menus.shown") : t("menus.hidden"),
          onSelect: () => updateUi((current) => ({ ...current, showDashboard: !current.showDashboard })),
        },
        {
          label: t("menus.pinnedBotsOpen"),
          trailing: listUi.pinnedOpen === "paseo" ? t("menus.paseoChatView") : t("menus.botsScreen"),
          // The chosen row closes this menu first, so the choices open just after.
          onSelect: () => { setTimeout(() => openPinnedOpenMenu(anchor), 0); },
        },
        ...(typeof AgentChat === "function" ? [{
          label: t("menus.nativeChat"),
          selected: nativeChat,
          onSelect: () => { void device.writeItem(viewKey, String(!nativeChat)).catch((error) => device.reportError(error)); },
        }] : []),
        {
          label: t("menus.chatOrder"),
          trailing: listUi.chatSort === "manual" ? t("menus.manual") : t("menus.lastActivity"),
          onSelect: () => updateUi((current) => ({ ...current, chatSort: current.chatSort === "manual" ? "activity" : "manual" })),
        },
        { kind: "separator" },
        {
          label: t("menus.autoRenameSettings"),
          icon: "Sparkles",
          trailing: autoRenameModelLabel(
            (latest.current.status === "ready" ? latest.current.values.autoRename : undefined) ?? DEFAULT_AUTO_RENAME,
            localProviders.data,
            {
              defaultLabel: t("defaults.default"),
              botModelLabel: t("autoRename.botModel"),
              formatBotModel: (model) => t("autoRename.botModelValue", { model }),
            },
          ),
          onSelect: () => setAutoRenameSettings(true),
        },
        ...(openScreen ? [{ label: t("menus.manageRoutines"), icon: "Clock", onSelect: () => openScreen({ screenId: "bot-routines" }) }] : []),
      ],
    });
  };

  /** The chat header's bot menu has no anchor of its own; hang it from the pane's top-right corner. */
  const openBotMenuFromPane = (bot: Bot) =>
    void measureAnchor(paneRef).then((rect) =>
      openBotMenu(bot, rect ? { x: rect.x + rect.width - 44, y: rect.y, width: 36, height: 36 } : { x: 0, y: 0, width: 0, height: 0 }, "kebab", selection?.chatId),
    );

  const sidebar = (
    <BotSidebar
      colors={colors}
      bots={listed}
      openTab={openTab}
      hiddenArchivedCount={listUi.showArchived ? 0 : archivedCount}
      selection={selection}
      ui={listUi}
      localHost={localHost}
      touch={isTouch}
      active={active}
      splash={layout.compact}
      bottomInset={bottomInset}
      onToggle={(botId) =>
        updateUi((current) => ({
          ...current,
          collapsed: current.collapsed.includes(botId) ? current.collapsed.filter((id) => id !== botId) : [...current.collapsed, botId],
        }))
      }
      onTogglePinnedSection={() => updateUi((current) => ({ ...current, pinnedCollapsed: !current.pinnedCollapsed }))}
      onShowArchived={() => updateUi((current) => ({ ...current, showArchived: true }))}
      onSelect={select}
      onNewBot={() => setCreating(true)}
      onBotMenu={openBotMenu}
      onChatMenu={openChatMenu}
      onReorderChats={(botId, order) =>
        updateUi((current) => ({ ...current, chatOrder: { ...current.chatOrder, [botId]: order } }))
      }
      onReorderBots={reorderBots}
      onDisplayMenu={openDisplayMenu}
      onEditTeam={setEditingTeam}
      onTeamMap={() => routed ? openScreen!(teamMapScreen()) : setTeamMap(true)}
      onCollapse={!layout.compact ? () => setSidebarOpen(false) : undefined}
    />
  );

  const tabProps = openTab
    ? {
        colors,
        tabs,
        openTab,
        onTab: (tab: string) => updateUi((current) => ({ ...current, tab })),
        onTeamMenu: openTeamMenu,
        onNewTeam: () => setEditingTeam("new" as const),
      }
    : null;

  const onStarted = (chatId: string, forAttachment = false) => {
    rememberStartedChat(host.id, params.draftId, chatId);
    // Finish the originating draft without interrupting a different conversation.
    if (!selectedBot || selectionRef.current !== selectionKey) return;
    const next = { botId: selectedBot.id, chatId };
    if (forAttachment && !nativeChat) pendingNativeChat = chatSelectionKey(selectedHost.key, next);
    if (routed && surfaceVisibility.isVisible()) select(next);
    else setSelection(next);
  };

  const openNativeChat = (id: string) => {
    if (selection?.chatId === null) onStarted(id, true);
    else setTemporaryNativeChat(chatKey);
  };

  const selectedChat = () => selectedBot && selection ? (
    <SelectedChat
      key={`${selectedBot.hostId ?? host.id}:${selectedBot.id}:${selection.chatId ?? "new"}`}
      colors={colors}
      theme={theme}
      bot={selectedBot}
      library={library}
      selection={selection}
      selectionIdentity={selectionKey}
      visible={surfaceVisibility.visible}
      host={selectedHost}
      active={active}
      streamMounted={!surfaceVisibility.explicitlyHidden}
      panelOpen={panel.open}
      hostHeader={routed}
      layout={layout}
      keyboardOpen={keyboardOpen}
      typeVersion={typeVersion}
      onBack={ownBack ? () => openScreen!({ screenId: "bots" }) : layout.compact && !routed ? () => setSelection(null) : undefined}
      onBotMenu={(anchor) => (anchor ? openBotMenu(selectedBot, anchor, "kebab", selection.chatId) : openBotMenuFromPane(selectedBot))}
      onTogglePanel={() => routed ? openPanel(selectedBot, null) : setPanel({ open: !panel.open, section: panel.section })}
      onStarted={onStarted}
      openNativeChat={canEmbed ? openNativeChat : undefined}
      onExitTemporaryNative={useNative && !nativeChat ? () => { pendingNativeChat = null; setTemporaryNativeChat(null); } : undefined}
      onArchiveChat={(botHost, chatId, kind, workspaceId) => archiveChat(selectedBot, botHost, chatId, kind, selectionKey, workspaceId)}
      onOpenChat={(chatId) => select({ botId: selectedBot.id, chatId })}
      onOpenBotChat={(botId, chatId) => select({ botId, chatId })}
      useNative={useNative}
      onNewChat={(forkId) => select({ botId: selectedBot.id, chatId: null, forkId })}
      openAgent={navigation?.openAgent}
      fileContextRef={activeChatFileRef}
      reusedWorkspace={reusedWorkspace}
    />
  ) : null;

  const pane = teamMap ? (
    <TeamMap
      colors={colors}
      groups={groups}
      bots={allBots}
      localHost={localHost}
      compact={layout.compact}
      hostHeader={routed}
      bottomInset={bottomInset}
      onBack={layout.compact ? () => setTeamMap(false) : undefined}
      onNewTeam={() => setEditingTeam("new")}
      onTeamFile={() => { void flush().then(() => setTeamFile(true)); }}
      onEditTeam={setEditingTeam}
      onOpenBot={(bot) => {
        if (routed) return openPanel(bot, "overview");
        select({ botId: bot.id, chatId: null }, { open: true, section: "overview" });
        setPanel({ open: true, section: "overview" });
      }}
    />
  ) : selectedBot && selection ? (
    selectedChat()
    ) : (
      <Splash colors={colors} />
    );

  const settingsPanel =
    selectedBot && panel.open ? (
      <BotPanel
        key={`${selectedBot.id}:${panelVersion}`}
        colors={colors}
        compact={layout.compact}
        hostHeader={routed}
        bottomInset={bottomInset}
        bot={selectedBot}
        localHost={localHost}
        history={settings.values.history}
        library={library}
        groups={groups}
        section={panel.section}
        onSection={(section) => routed ? openPanel(selectedBot, section) : setPanel({ open: true, section })}
        onClose={() => setPanel({ open: false, section: panel.section })}
        onPatch={(patch) => patchBot(selectedBot.id, patch)}
        sidebarPinned={listUi.sidebarBots.includes(selectedBot.id)}
        onToggleSidebar={() => toggleSidebar(selectedBot.id)}
        flush={flush}
        onRestore={(snapshot) => {
          patchBot(selectedBot.id, snapshot);
          setPanelVersion((version) => version + 1);
          toast.show(t("surface.restored"), { variant: "success" });
        }}
        onSetup={() => select({ botId: selectedBot.id, chatId: null, prompt: SETUP_PROMPT, title: t("surface.setupTitle") })}
        onOpenChat={(chatId) => {
          select({ botId: selectedBot.id, chatId });
          // On phones the panel covers the chat.
          if (layout.compact && !routed) setPanel({ open: false, section: panel.section });
        }}
      />
    ) : null;

  const libraryScreen = libraryView ? (
    <LibraryView
      colors={colors}
      layout={layout}
      hostNavigation={routed}
      bottomInset={bottomInset}
      values={settings.values}
      commit={commit}
      target={libraryView.target}
      onTarget={(target) => routed ? enterLibrary(target) : setLibraryView({ target })}
      onBack={() => setLibraryView(null)}
    />
  ) : null;

  // On desktop Skills & Tools takes over the screen, like Paseo's settings.
  if (libraryScreen && !layout.compact) {
    return <View ref={surfaceVisibility.ref} collapsable={false} style={{ flex: 1, backgroundColor: colors.surface0, paddingBottom: keyboardHeight }}>{libraryScreen}</View>;
  }

  // AgentChat shifts its own composer. In wide layouts the other columns
  // still need the keyboard space for sidebar search and bot settings.
  const dialogOpen = editingTeam || creating || teamFile || renamingChat || autoRenameSettings || renaming || exporting;
  const activeNativeChat = useNative && !libraryScreen && !teamMap && !dialogOpen && !(layout.compact && settingsPanel);
  const columnPadding = activeNativeChat ? keyboardHeight : 0;

  return (
    <LibraryNavigation.Provider value={(target = null) => enterLibrary(target)}>
    <View
      ref={surfaceVisibility.ref}
      collapsable={false}
      style={{ flex: 1, backgroundColor: colors.surface0, paddingBottom: activeNativeChat ? 0 : keyboardHeight }}
    >
      {routed ? (
        <View ref={paneRef} collapsable={false} style={{ flex: 1 }}>
          {ownBack && !(selection && screen === "bot-chat") ? <MobileNavigation colors={colors} screen={screen} params={params} openScreen={openScreen!} /> : null}
          {libraryScreen ?? settingsPanel ?? (selection || teamMap ? pane : (
            <>
              {tabProps ? <TeamTabSwitcher {...tabProps} /> : null}
              {sidebar}
            </>
          ))}
        </View>
      ) : layout.compact ? (
        <View ref={paneRef} collapsable={false} style={{ flex: 1 }}>
          {tabProps ? <TeamTabSwitcher {...tabProps} /> : null}
          {sidebar}
          {selection || teamMap ? <SlideOver onClose={() => (teamMap ? setTeamMap(false) : setSelection(null))}>{pane}</SlideOver> : null}
          {settingsPanel ? (
            <SlideOver onClose={() => setPanel({ open: false, section: null })} onBack={() => (panel.section ? goBack() : false)}>
              {settingsPanel}
            </SlideOver>
          ) : null}
          {libraryScreen ? <SlideOver onClose={() => setLibraryView(null)}>{libraryScreen}</SlideOver> : null}
        </View>
      ) : (
        <>
          {tabProps ? <TeamTabsRow {...tabProps} /> : null}
          <View style={{ flex: 1, flexDirection: "row" }}>
            <View
              testID="bots-sidebar-column"
              style={{
                width: liveListWidth, paddingBottom: columnPadding,
                borderRightWidth: 1,
                borderRightColor: colors.border,
                backgroundColor: nativeTokens(colors).surfaceSidebar,
              }}
            >
              <View style={sidebarOpen || willExpand ? { flex: 1, overflow: "hidden", opacity: willCollapse ? 0.55 : willExpand ? 0.65 : 1 } : { display: "none" }}>
                {sidebar}
              </View>
              {!sidebarOpen ? (
                <View style={willExpand ? { display: "none" } : { flex: 1, width: RAIL_WIDTH }}>
                  <BotRail
                    active={active}
                    colors={colors}
                    bots={listed}
                    openTab={openTab}
                    selection={selection}
                    ui={listUi}
                    localHost={localHost}
                    touch={isTouch}
                    bottomInset={bottomInset}
                    onExpand={() => setSidebarOpen(true)}
                    onSelect={select}
                    onNewBot={() => setCreating(true)}
                    onTeamMap={() => setTeamMap(true)}
                    onBotMenu={openBotMenu}
                  />
                </View>
              ) : null}
            </View>
            <View ref={paneRef} collapsable={false} style={{ flex: 1, minWidth: 0 }}>{pane}</View>
            <ResizeHandle
              testID={isTouch ? "bots-resize-pill" : "bots-resize-handle"}
              side="right"
              anchorLeft={liveListWidth}
              width={liveListWidth}
              touch={isTouch}
              colors={colors}
              onResize={(width) => setDragWidths((current) => ({ ...current, list: width }))}
              onDragEnd={({ startWidth, dx, cancelled }) => {
                setDragWidths((current) => ({ ...current, list: undefined }));
                if (cancelled) return;
                const outcome = resolveSidebarDragEnd({
                  wasCollapsed: !sidebarOpen,
                  startWidth,
                  dx,
                  maxWidth: maxListWidth,
                });
                if (!outcome) return;
                if (outcome.collapsed) {
                  setSidebarOpen(false);
                } else {
                  setSidebarOpen(true);
                  commitWidth("listWidth", outcome.width);
                }
              }}
            />
            {settingsPanel && columns.panel !== null ? (
              <View style={{ width: columns.panel, paddingBottom: columnPadding, borderLeftWidth: 1, borderLeftColor: colors.border }}>
                {settingsPanel}
                <ResizeHandle side="left" width={columns.panel} colors={colors} onResize={(width) => setDragWidths((current) => ({ ...current, panel: width }))} onCommit={(width) => commitWidth("panelWidth", width)} />
              </View>
            ) : null}
          </View>
        </>
      )}

      {editingTeam ? (
        <TeamSheet
          colors={colors}
          group={editingTeam === "new" ? null : editingTeam}
          groups={groups}
          bots={allBots}
          onClose={() => setEditingTeam(null)}
          onSave={(draft) => {
            const id = editingTeam === "new" ? null : editingTeam.id;
            const teamId = id ?? newGroupId();
            setEditingTeam(null);
            // A new team opens in its tab.
            void commit((values) => ({ ...values, groups: saveTeam(values.groups ?? [], id, draft, teamId, new Date().toISOString()) })).then((saved) => saved && !id && updateUi((current) => ({ ...current, tab: teamId })));
          }}
          onDelete={editingTeam === "new" ? undefined : () => void deleteTeam(editingTeam).then((deleted) => deleted && setEditingTeam(null))}
        />
      ) : null}
      {creating ? (
        <NewBotDialog
          colors={colors}
          onClose={() => setCreating(false)}
          presets={settings.status === "ready" ? (settings.values.presets ?? []) : []}
          defaults={settings.values.defaults ?? DEFAULT_BOT_DEFAULTS}
          localHost={localHost}
          onDefaultsChange={(patch) => { void commit((values) => ({ ...values, defaults: { ...(values.defaults ?? DEFAULT_BOT_DEFAULTS), ...patch } })); }}
          onDeletePreset={async (preset) => {
            if (await confirmDialog({ title: t("surface.deletePresetTitle"), message: t("surface.deletePresetMessage", { name: preset.name }), confirmLabel: t("common.delete"), destructive: true })) {
              await commit((values) => ({ ...values, presets: (values.presets ?? []).filter((entry) => entry.id !== preset.id) }));
            }
          }}
          onCreate={(start, defaults) => {
            setCreating(false);
            const bot = start?.preset ? botFromPreset(defaultProvider(), start.preset) : newBot(defaultProvider(), start?.template);
            void addBot(applyDefaults(bot, defaults, defaultProvider()), start ? "overview" : "identity");
          }}
          onImport={async (json) => {
            const { bots, teams } = await importTeam({ json });
            setCreating(false);
            const saved = await commit((values) => addImportedBots(values, bots, teams));
            const first = bots[0]?.bot;
            if (saved && first) {
              if (routed) openPanel(first, "overview");
              else {
                select({ botId: first.id, chatId: null }, { open: true, section: "overview" });
                setPanel({ open: true, section: "overview" });
              }
              if (bots.length > 1) toast.show(t("surface.addedBots", { count: bots.length }), { variant: "success" });
            }
          }}
        />
      ) : null}

      {teamFile ? <TeamFileDialog colors={colors} onClose={() => setTeamFile(false)} /> : null}

      {renamingChat ? (
        <RenameDialog
          colors={colors}
          title={t("surface.renameChat")}
          initialValue={displayTitle(renamingChat.chat.title)}
          placeholder={t("surface.chatTitlePlaceholder")}
          submitLabel={t("common.save")}
          maxLength={MAX_CHAT_TITLE_CHARS}
          onSuggest={async (override) => (await suggestTitle({ agentId: renamingChat.chat.id, ...(override ? { override } : {}) })).title}
          autoRename={{
            value: (settings.status === "ready" ? settings.values.autoRename : undefined) ?? DEFAULT_AUTO_RENAME,
            localHost,
            bot: renamingChat.bot,
            onSave: (autoRename) => commit((values) => ({ ...values, autoRename })),
          }}
          onClose={() => setRenamingChat(null)}
          onSubmit={async (title) => {
            await renameChat({ agentId: renamingChat.chat.id, title });
            const botHost = resolveHost(renamingChat.bot.hostId);
            await queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats", botHost.key, renamingChat.bot.id] });
          }}
        />
      ) : null}
      {autoRenameSettings ? (
        <AutoRenameDialog
          colors={colors}
          localHost={localHost}
          initial={(settings.status === "ready" ? settings.values.autoRename : undefined) ?? DEFAULT_AUTO_RENAME}
          onSave={(autoRename) => void commit((values) => ({ ...values, autoRename }))}
          onClose={() => setAutoRenameSettings(false)}
        />
      ) : null}
      {renaming ? (
        <RenameDialog
          colors={colors}
          title={t("surface.renameBot")}
          initialValue={renaming.name}
          placeholder={renaming.name}
          onClose={() => setRenaming(null)}
          onSubmit={async (name) => {
            if (!(await updateBot(renaming.id, { name }, true))) throw new Error(t("common.unableToSave"));
            // The identity section holds its own copy of the name.
            if (panel.open && selection?.botId === renaming.id) setPanelVersion((version) => version + 1);
          }}
        />
      ) : null}

      {exporting ? <ExportDialog colors={colors} bot={exporting} onClose={() => setExporting(null)} /> : null}
    </View>
    </LibraryNavigation.Provider>
  );
}

/**
 * The way up when Paseo's header has none: its close button on wider surfaces, or a
 * page the app restored at launch without Back history. One level, like Paseo's Back.
 */
function MobileNavigation({ colors, screen, params, openScreen }: {
  colors: Colors;
  screen: BotScreen;
  params: PluginScreenProps["params"];
  openScreen(input: PluginOpenScreenInput): void;
}) {
  const t = useStrings(surfaceStrings);
  const parent = parentScreen(screen, params) ?? { label: t("common.bots"), target: { screenId: "bots" } };
  const label = parent.target.screenId === "bots" ? t("common.bots") : parent.label;
  return (
    <View style={{ height: 44, flexDirection: "row", alignItems: "center", paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface0 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("surface.backTo", { label: label.toLowerCase() })}
        onPress={() => openScreen(parent.target)}
        style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 8, backgroundColor: pressed ? colors.surface1 : "transparent" })}
      >
        <Icon name="ArrowLeft" size={20} color={colors.foregroundMuted} />
        <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: ui(14) }}>{label}</Text>
      </Pressable>
    </View>
  );
}

interface SelectedChatProps {
  /** The Bots surface is on screen and the app is in front. */
  visible: boolean;
  /** False while the surface is dormant or hidden; pauses chat sync. */
  active: boolean;
  /** False only when the surface is explicitly hidden; unmounts the heavy stream subtree. */
  streamMounted: boolean;
  colors: Colors;
  /** The full theme, threaded to the stream for genui cards. */
  theme: PluginTheme;
  bot: Bot;
  library: Library;
  selection: Selection;
  selectionIdentity: string;
  host: BotHost;
  panelOpen: boolean;
  hostHeader?: boolean;
  layout: PluginScreenProps["layout"];
  keyboardOpen: boolean;
  typeVersion: number;
  onBack?(): void;
  onBotMenu(anchor: LayoutRectangle | null): void;
  onTogglePanel(): void;
  onStarted(chatId: string): void;
  onArchiveChat(host: BotHost, chatId: string, kind: ClientSlashCommandKind, workspaceId?: string | null): void;
  onOpenChat(chatId: string): void;
  onOpenBotChat?(botId: string, chatId: string): void;
  useNative: boolean;
  openNativeChat?(chatId: string): void;
  onExitTemporaryNative?(): void;
  /** Opens a new chat draft for this bot. */
  onNewChat(forkId?: string): void;
  /** Paseo's navigation to an agent's own chat view; unset where the app can't navigate. */
  openAgent?: PluginHostNavigationActions["openAgent"];
  fileContextRef: MutableRefObject<ActiveChatFileContext | null>;
  reusedWorkspace: MutableRefObject<{ botId: string; workspaceId: string } | null>;
}

function SelectedChat({ visible, active, streamMounted, colors, theme, bot, library, selection, selectionIdentity, host, panelOpen, hostHeader, layout, keyboardOpen, typeVersion, onBack, onBotMenu, onTogglePanel, onStarted, onArchiveChat, onOpenChat, onOpenBotChat, onNewChat, useNative, openNativeChat, onExitTemporaryNative, openAgent, fileContextRef, reusedWorkspace }: SelectedChatProps) {
  const chat = useChat(host.api, selection.chatId, host.isLocal, active);
  const chatId = selection.chatId;
  const openAgentInPaseo = useMemo(
    () => (openAgent && host.online ? (agentId: string) => openAgent({ agentId, serverId: host.key }) : undefined),
    [openAgent, host.online, host.key],
  );
  const openInPaseo = useMemo(
    () => (openAgentInPaseo && chatId ? () => openAgentInPaseo(chatId) : undefined),
    [openAgentInPaseo, chatId],
  );
  const reportActivity = useChatSeen(selection.chatId, host.isLocal, visible, chat.agent?.requiresAttention === true, !chat.loading && !!chat.agent);
  const ensureHome = useRpc(ensureBotHomeRpc);
  const compose = useRpc(systemPromptRpc);
  const mountServers = useRpc(mountRpc);
  const configureRpc = useRpc(chatConfigureRpc);
  const capabilitiesRpc = useRpc(chatCapabilitiesRpc);
  const switchProviderRpc = useRpc(chatSwitchProviderRpc);
  const providers = useProviders(host);
  const profiles = useAgentProfiles(host);
  const capabilities = useQuery({
    queryKey: ["paseo-bots", "chat-capabilities", host.key],
    enabled: active && host.isLocal && host.online,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      try {
        return await capabilitiesRpc({});
      } catch {
        return { providerSwitching: false };
      }
    },
  });
  const supportsProviderSwitching = Boolean(host.isLocal && capabilities.data?.providerSwitching);
  const queryClient = useQueryClient();
  const cachedChats = host.isLocal && chatId ? queryClient.getQueryData<PaseoAgent[]>(["paseo-bots", "chats", host.key, bot.id]) ?? [] : [];
  const agent = (chat.agent?.workspaceId && chat.agent.cwd ? chat.agent : null)
    ?? (chatId ? cachedChats.find((entry) => entry.id === chatId && entry.workspaceId && entry.cwd) : undefined);
  useEffect(() => {
    if (useNative || !host.isLocal || !host.online || !agent?.workspaceId || !agent.cwd) return;
    const ctx: ActiveChatFileContext = { workspaceId: agent.workspaceId, cwd: agent.cwd, serverId: host.key };
    fileContextRef.current = ctx;
    return () => { if (fileContextRef.current === ctx) fileContextRef.current = null; };
  }, [fileContextRef, useNative, host.isLocal, host.online, host.key, agent?.workspaceId, agent?.cwd]);
  const toast = useToast();
  const t = useStrings(surfaceStrings);
  const composerDrafts = useDraftStore();
  const activeFork = useRef<symbol | null>(null);
  useEffect(() => () => { activeFork.current = null; }, [selectionIdentity, visible]);
  const deviceStorage = useDeviceStorage();
  const [draftOverride, setDraftOverride] = useState<ChatControlOverride>(() =>
    !selection.chatId ? (readRememberedBotSelection(deviceStorage, host.key, bot) ?? {}) : {},
  );
  useEffect(() => {
    if (!selection.chatId && draftOverride.provider && providers.data?.length) {
      if (!providers.data.some((entry) => entry.provider === draftOverride.provider)) {
        setDraftOverride({});
      }
    }
  }, [selection.chatId, draftOverride.provider, providers.data]);
  const [stagedSwitch, setStagedSwitch] = useState<StagedProviderSwitch | null>(null);
  useEffect(() => {
    if (stagedSwitch && chat.agent?.provider && stagedSwitch.provider === chat.agent.provider) {
      setStagedSwitch(null);
    }
  }, [stagedSwitch, chat.agent?.provider]);
  const activeStagedSwitch =
    selection.chatId && supportsProviderSwitching && stagedSwitch && chat.agent?.provider && stagedSwitch.provider !== chat.agent.provider
      ? stagedSwitch
      : null;
  const activeProviderId = activeStagedSwitch?.provider || chat.agent?.provider || draftOverride.provider || bot.provider;
  const providerEntry = providers.data?.find((entry) => entry.provider === activeProviderId) ?? null;
  const draftModelForControls = activeStagedSwitch
    ? activeStagedSwitch.model
    : (draftOverride.model !== undefined
        ? draftOverride.model
        : activeProviderId === bot.provider
          ? bot.model
          : null) ?? defaultModel((providerEntry?.models ?? []).filter((model) => model.isSelectable !== false))?.model.id ?? null;
  const providerControlsCwd = agent?.cwd || bot.cwd || "/";
  const providerControls = useProviderControls(host, activeProviderId, draftModelForControls, providerControlsCwd, active && (!selection.chatId || !!activeStagedSwitch));
  // Settings only a new chat picks up (provider, soul, skills, tools) changed since this one started (#54).
  const drift = useMemo<ChatDriftNotice | null>(() => {
    const found = selection.chatId ? chatSettingsDrift(bot, chat.agent) : null;
    if (!found || !chat.agent) return null;
    return {
      ...found,
      from: formatProviderModel(chat.agent.provider, chat.agent.model, providers.data),
      to: formatProviderModel(bot.provider, bot.model, providers.data),
    };
  }, [selection.chatId, bot, chat.agent, providers.data]);

  const createChat = async (message: string, firstTurn?: Omit<OutgoingMessage, "text">, title?: string) => {
    if (!host.api) throw new Error(t("surface.offline", { host: host.label }));
    const effectiveBot = applyDraftOverrideToBot(bot, draftOverride);
    // The bot's folder holds its memory and skills even when it works elsewhere.
    const home = await ensureHome({ botId: bot.id });
    const placement = effectiveBot.cwd ? { path: effectiveBot.cwd, projectRoot: null } : { path: home.path, projectRoot: home.root };
    const { systemPrompt } = await compose({ bot: effectiveBot, local: host.isLocal, message });
    // The plugin's tools and connected apps go through this host's relay, so only bots here get them.
    const agentId = newUuid();
    const plugin = host.isLocal ? await mountServers({ botId: effectiveBot.id, agentId }) : {};
    const pinnedWorkspaceId = reusedWorkspace.current?.botId === bot.id ? reusedWorkspace.current.workspaceId : undefined;
    const id = await startBotChat(host.api, {
      bot: effectiveBot,
      library,
      ...(host.isLocal ? { agentId } : {}),
      plugin,
      placement,
      ...(pinnedWorkspaceId ? { workspaceId: pinnedWorkspaceId } : {}),
      title,
      systemPrompt,
      ...(draftOverride.options ? { options: draftOverride.options } : {}),
      ...(firstTurn ? {
        prompt: message,
        images: firstTurn.images,
        attachments: firstTurn.attachments,
        clientMessageId: firstTurn.messageId,
      } : {}),
    });
    if (pinnedWorkspaceId && reusedWorkspace.current?.workspaceId === pinnedWorkspaceId) reusedWorkspace.current = null;
    void queryClient.invalidateQueries({ queryKey: ["paseo-bots", "all-workspaces", host.key] });
    await queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats", host.key, bot.id] });
    return id;
  };

  const start = async ({ text, ...firstTurn }: OutgoingMessage, title?: string) => {
    const release = beginDraftCreation(composerDrafts, composerDraftKey(host.key, bot.id, null, selection.forkId));
    try {
      onStarted(await createChat(text, firstTurn, title));
    } finally {
      release();
    }
  };

  const startForAttach = async () => {
    try {
      await startChatForAttachment({
        store: composerDrafts, hostKey: host.key, botId: bot.id, forkId: selection.forkId,
        createChat, onStarted, openNativeChat, openAgent: openAgentInPaseo,
      });
    } catch (error) {
      toast.error(t("surface.startError", { error: errorText(error) }));
    }
  };
  const attachNative = openNativeChat && (chatId === null ? startForAttach : () => openNativeChat(chatId));

  // Keep the bot's workspace named after the bot when the bot itself is renamed, never a custom title.
  const previousBotName = useRef(bot.name);
  useEffect(() => {
    const previous = previousBotName.current;
    previousBotName.current = bot.name;
    if (!host.api || bot.cwd || !bot.name.trim() || previous === bot.name) return;
    const api = host.api;
    const timer = setTimeout(() => {
      void ensureHome({ botId: bot.id })
        .then((home) => syncBotWorkspaceTitle(api, bot, { path: home.path, projectRoot: home.root }, previous))
        .catch(() => {});
    }, 1000);
    return () => clearTimeout(timer);
    // Only the name matters here.
  }, [bot.name, host.api]);

  // "Set up with the bot" opens a new chat that sends its first message straight away.
  const autoStartedSelection = useRef<string | null>(null);
  useEffect(() => {
    if (selection.chatId !== null || !selection.prompt || autoStartedSelection.current === selectionIdentity || !host.api) return;
    autoStartedSelection.current = selectionIdentity;
    if (!claimAutomaticChat(selectionIdentity)) return;
    start({ text: selection.prompt, messageId: newMessageId(), images: [], attachments: [] }, selection.title).catch((error: unknown) => {
      retryAutomaticChat(selectionIdentity);
      toast.error(t("surface.startError", { error: errorText(error) }));
    });
  }, [host.api, selection, selectionIdentity]);

  const runClientCommand = (kind: ClientSlashCommandKind) => {
    const id = selection.chatId;
    if (!id) return;
    onArchiveChat(host, id, kind, agent?.workspaceId ?? chat.agent?.workspaceId ?? null);
  };

  const appliedConfigRef = useRef<{ chatId: string; selection: ChatControlOverride } | null>(null);
  useEffect(() => {
    appliedConfigRef.current = null;
  }, [selection.chatId, chat.agent?.provider, chat.agent?.model, chat.agent?.thinkingOptionId, chat.agent?.currentModeId, chat.agent?.options]);

  const persistLiveBotSelection = (chatId: string, update: Partial<ChatControlOverride>) => {
    const base: ChatControlOverride =
      appliedConfigRef.current?.chatId === chatId
        ? appliedConfigRef.current.selection
        : {
            provider: chat.agent?.provider || bot.provider,
            model: chat.agent?.model ?? null,
            thinkingOptionId: chat.agent?.thinkingOptionId ?? null,
            modeId: chat.agent?.currentModeId ?? null,
            ...(chat.agent?.options && Object.keys(chat.agent.options).length > 0 ? { options: chat.agent.options } : {}),
          };
    const mergedOptions =
      update.options !== undefined ? { ...(base.options ?? {}), ...update.options } : base.options;
    const next: ChatControlOverride = {
      ...base,
      ...update,
      ...(mergedOptions && Object.keys(mergedOptions).length > 0 ? { options: mergedOptions } : {}),
    };
    appliedConfigRef.current = { chatId, selection: next };
    writeRememberedBotSelection(deviceStorage, host.key, bot.id, next);
  };

  const configureChat = async (patch: ChatConfigPatch) => {
    const id = selection.chatId;
    if (!id) return;
    await configureRpc({ agentId: id, ...patch });
    persistLiveBotSelection(id, {
      ...(patch.modelId !== undefined ? { model: patch.modelId } : {}),
      ...(patch.thinkingOptionId !== undefined ? { thinkingOptionId: patch.thinkingOptionId } : {}),
      ...(patch.modeId !== undefined ? { modeId: patch.modeId } : {}),
    });
    if (host.api) await host.api.agents.ref(id).refresh().catch(() => {});
    void queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats", host.key, bot.id] });
  };

  const setChatOptions = async (optionsPatch: Record<string, unknown>) => {
    const id = selection.chatId;
    if (!id || !host.api || Object.keys(optionsPatch).length === 0) return;
    await host.api.agents.ref(id).setOptions(optionsPatch);
    persistLiveBotSelection(id, { options: optionsPatch });
    await host.api.agents.ref(id).refresh().catch(() => {});
    void queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats", host.key, bot.id] });
  };

  const saveProfile = host.api && typeof host.api.config?.patch === "function"
    ? async (nextProfile: PickerAgentProfile) => {
        const current = await host.api!.config.get();
        const existing = current.config.agentProfiles ?? [];
        const updated = existing.some((entry) => entry.id === nextProfile.id)
          ? existing.map((entry) => {
              if (entry.id !== nextProfile.id) return entry;
              const merged = { ...entry, ...nextProfile };
              if (nextProfile.provider !== entry.provider && !nextProfile.options) {
                delete merged.options;
              }
              return merged;
            })
          : [...existing, nextProfile];
        await host.api!.config.patch({ agentProfiles: updated as never });
        await queryClient.invalidateQueries({ queryKey: ["paseo-bots", "profiles", host.key] });
      }
    : undefined;

  const deleteProfile = host.api && typeof host.api.config?.patch === "function"
    ? async (profileId: string) => {
        const current = await host.api!.config.get();
        const existing = current.config.agentProfiles ?? [];
        await host.api!.config.patch({ agentProfiles: existing.filter((entry) => entry.id !== profileId) as never });
        await queryClient.invalidateQueries({ queryKey: ["paseo-bots", "profiles", host.key] });
      }
    : undefined;

  const switchChatProvider = async (
    message: OutgoingMessage & { activeTurnBehavior?: "queue" },
    target: StagedProviderSwitch,
  ) => {
    const id = selection.chatId;
    if (!id) return;
    await switchProviderRpc({
      agentId: id,
      provider: target.provider,
      model: target.model,
      modeId: target.modeId,
      thinkingOptionId: target.thinkingOptionId,
      ...(target.options && Object.keys(target.options).length > 0 ? { providerOptions: target.options } : {}),
      text: message.text,
      messageId: message.messageId,
      ...(message.images.length ? { images: message.images } : {}),
      ...(message.attachments.length ? { attachments: message.attachments } : {}),
      ...(message.activeTurnBehavior ? { activeTurnBehavior: message.activeTurnBehavior } : {}),
    });
    writeRememberedBotSelection(deviceStorage, host.key, bot.id, {
      provider: target.provider,
      model: target.model,
      thinkingOptionId: target.thinkingOptionId,
      modeId: target.modeId,
      ...(target.options ? { options: target.options } : {}),
    });
    setStagedSwitch((current) => (current?.provider === target.provider ? null : current));
    if (host.api) await host.api.agents.ref(id).refresh().catch(() => {});
    void queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats", host.key, bot.id] });
  };

  const refreshProviders = host.api
    ? async () => {
        if (typeof host.api!.providers?.refresh === "function") {
          await host.api!.providers.refresh().catch(() => {});
        }
        const [snapshot, config] = await Promise.all([
          host.api!.providers.snapshot(),
          typeof host.api!.config?.get === "function" ? host.api!.config.get().catch(() => null) : Promise.resolve(null),
        ]);
        const nextProviders = expandProviderSnapshotEntries(snapshot).filter((entry) => entry.enabled);
        queryClient.setQueryData(["paseo-bots", "providers", host.key], nextProviders);
        if (config?.config.agentProfiles) {
          queryClient.setQueryData(["paseo-bots", "profiles", host.key], config.config.agentProfiles);
        }
        return {
          providers: nextProviders,
          ...(config?.config.agentProfiles ? { profiles: config.config.agentProfiles } : {}),
        };
      }
    : undefined;

  return (
    <ChatPane
      onActivity={reportActivity}
      colors={colors}
      theme={theme}
      playAudio={playAudioDataUrl}
      bot={bot}
      host={host}
      chat={chat}
      chatId={selection.chatId}
      active={active}
      streamMounted={streamMounted}
      panelOpen={panelOpen}
      hostHeader={hostHeader}
      layout={layout}
      keyboardOpen={keyboardOpen}
      typeVersion={typeVersion}
      onBack={onBack}
      onBotMenu={onBotMenu}
      onTogglePanel={onTogglePanel}
      onStart={start}
      onAttachNative={attachNative}
      providerEntry={providerEntry}
      providers={providers.data}
      profiles={profiles.data}
      providerControls={providerControls.data}
      onRefreshProviders={refreshProviders}
      onSaveProfile={saveProfile}
      onDeleteProfile={deleteProfile}
      onSetOptions={selection.chatId && host.isLocal ? setChatOptions : undefined}
      draftOverride={draftOverride}
      onDraftOverride={(patch) => {
        setDraftOverride((current) => {
          const next = mergeDraftOverride(current, patch, bot.provider);
          writeRememberedBotSelection(deviceStorage, host.key, bot.id, next);
          return next;
        });
      }}
      onConfigureChat={selection.chatId && host.isLocal ? configureChat : undefined}
      supportsProviderSwitching={supportsProviderSwitching}
      stagedSwitch={activeStagedSwitch}
      onStageSwitch={selection.chatId && supportsProviderSwitching ? setStagedSwitch : undefined}
      onSwitchProvider={selection.chatId && supportsProviderSwitching ? switchChatProvider : undefined}
      onClientCommand={selection.chatId ? runClientCommand : undefined}
      onOpenChat={onOpenChat}
      onOpenBotChat={onOpenBotChat}
      onOpenInPaseo={chatId === null && openAgentInPaseo && !openNativeChat ? startForAttach : openInPaseo}
      drift={drift}
      nativeChat={useNative}
      onExitTemporaryNative={onExitTemporaryNative}
      forkId={selection.forkId}
      onFork={chatId && host.api ? async (row) => {
        try {
          const request = activeFork.current = Symbol();
          const entries = await fullTimeline(host.api!, chatId);
          if (!visible || activeFork.current !== request) return;
          const history = forkHistory(entries.map((entry) => ({ ...entry, item: { ...entry.item } })), row);
          if (!history) throw new Error(t("menus.forkError"));
          const forkId = newUuid();
          composerDrafts.set(composerDraftKey(host.key, bot.id, null, forkId), { text: "", attachments: [history] });
          onNewChat(forkId);
        } catch (error) { toast.error(errorText(error)); }
      } : undefined}
      onNewChat={() => onNewChat()}
      onOpenAgentInPaseo={openAgentInPaseo}
    />
  );
}
