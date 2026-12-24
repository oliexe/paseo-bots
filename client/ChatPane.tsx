import type { PluginTheme } from "@getpaseo/plugin";
import { AgentChat, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View, type LayoutRectangle } from "react-native";
import type { toWire } from "../shared/attachments";
import type { Bot } from "../shared/bot";
import { displayTitle } from "../shared/chat";
import { quoteMessage, type MessageBookmark } from "../shared/bookmarks";
import { Avatar } from "./Avatar";
import { Composer } from "./chat/Composer";
import { DriftNotice, type ChatDriftNotice } from "./chat/DriftNotice";
import { ChatStream } from "./chat/Stream";
import { SubagentsTrack } from "./chat/SubagentsTrack";
import { useAgentStepsLevel } from "./chat/stream/steps-preference";
import { BookmarksSheet, useMessageBookmarks } from "./chat/Bookmarks";
import { pendingBookmarkReveal, requestBookmarkReveal, takeBookmarkReveal } from "./chat/bookmark-reveal";
import { insertDraftText, useDraftStore } from "./chat/composer/drafts";
import type { ChatConfigPatch, ChatControlOverride, PickerAgentProfile, ProviderCatalogEntry, ProviderOptionControl, StagedProviderSwitch } from "./chat/composer/controls-logic";
import type { PickerRefreshResult } from "./chat/composer/ModelProfilePicker";
import { composerDraftKey, type ClientSlashCommandKind } from "./chat/composer/logic";
import { useChatSubagents, type BotHost } from "./data";
import { errorText, nativeTokens } from "./native";
import { ui } from "./typography";
import { measureAnchor } from "./ui/Menu";
import { listenForFind } from "./web";
import type { ChatState } from "./useChat";
import { HeaderButton } from "./ui/HeaderButton";
import { useStrings } from "./i18n";
import { surfaceStrings } from "./i18n/surface";
import { CUSTOM_CHAT_TEST_ID, NATIVE_CHAT_TEST_ID } from "./file-link-click";

type Colors = PluginTheme["colors"];

export interface ChatPaneProps {
  colors: Colors;
  /** The full theme, for renderers that need more than colors (genui cards). */
  theme: PluginTheme;
  /** Plays a genui card's audio; null when the client hasn't captured one. */
  playAudio?: ((dataUrl: string) => Promise<void>) | null;
  bot: Bot;
  host: BotHost;
  chat: ChatState;
  chatId: string | null;
  /** False while the surface is dormant or hidden; pauses polling like subagent refreshes. */
  active?: boolean;
  onActivity?(): void;
  /** False when the surface is explicitly hidden; unmounts the heavy stream subtree. Defaults to `active`. */
  streamMounted?: boolean;
  panelOpen: boolean;
  hostHeader?: boolean;
  layout: { compact: boolean; platform: "ios" | "android" | "web" };
  keyboardOpen: boolean;
  /** Bumps when Paseo's font sizes change, so list rows re-render. */
  typeVersion: number;
  onBack?(): void;
  /** Opens the bot menu anchored to the header's "···" button. */
  onBotMenu(anchor: LayoutRectangle | null): void;
  onTogglePanel(): void;
  /** Creates the chat with its first message. */
  onStart(message: OutgoingMessage): Promise<void>;
  /** Opens the embedded composer, creating an idle chat for a draft. */
  onAttachNative?(): void;
  /** Provider catalog entry for this chat's provider (models, thinking options, modes). */
  providerEntry?: ProviderCatalogEntry | null;
  /** Enabled providers on the host (for draft cross-provider switching & search). */
  providers?: readonly ProviderCatalogEntry[];
  /** Saved agent profiles on the host. */
  profiles?: readonly PickerAgentProfile[];
  providerControls?: { controls?: readonly ProviderOptionControl[]; options?: Record<string, unknown> } | null;
  onRefreshProviders?(): Promise<PickerRefreshResult | void>;
  onSaveProfile?(profile: PickerAgentProfile): Promise<void>;
  onDeleteProfile?(profileId: string): Promise<void>;
  onSetOptions?(options: Record<string, unknown>): Promise<void>;
  /** Unsent per-draft overrides when `chatId === null`. */
  draftOverride?: ChatControlOverride;
  onDraftOverride?(patch: ChatControlOverride): void;
  /** Updates model, thinking level or approval mode on a live local bot chat. */
  onConfigureChat?(patch: ChatConfigPatch): Promise<void>;
  /** True when the host supports switching providers mid-chat via `switchAgentProvider`. */
  supportsProviderSwitching?: boolean;
  /** Pending cross-provider switch staged for the next sent message on a live chat. */
  stagedSwitch?: StagedProviderSwitch | null;
  onStageSwitch?(next: StagedProviderSwitch | null): void;
  onSwitchProvider?(
    message: OutgoingMessage & { activeTurnBehavior?: "queue" },
    target: StagedProviderSwitch,
  ): Promise<void>;
  /** Executes a built-in Paseo client slash command (e.g. /clear, /exit). */
  forkId?: string;
  onFork?(row: import("./chat/stream/fork").ForkRow): void;
  nativeChat?: boolean;
  /** Exits the temporary embedded Paseo view opened for mobile attachments. */
  onExitTemporaryNative?(): void;
  onClientCommand?(kind: ClientSlashCommandKind): void | Promise<void>;
  /** Shows another chat of this bot (a routine run's own chat). */
  onOpenChat(chatId: string): void;
  onOpenBotChat?(botId: string, chatId: string): void;
  /** Opens this chat in Paseo's own chat view (other plugins' cards are interactive there). */
  onOpenInPaseo?(): void;
  /** How this open chat differs from the bot's current settings, which only new chats pick up. */
  drift?: ChatDriftNotice | null;
  /** Opens a new chat draft for this bot. */
  onNewChat?(): void;
  /** Opens a specific agent (such as a delegated subagent) in Paseo's chat view. */
  onOpenAgentInPaseo?(agentId: string): void;
}


export type { ChatDriftNotice };

export interface OutgoingMessage {
  text: string;
  messageId: string;
  images: { data: string; mimeType: string }[];
  attachments: ReturnType<typeof toWire>["attachments"];
}

export function ChatPane({ colors, theme, playAudio, bot, host, chat, chatId, active = true, streamMounted = active, onActivity, panelOpen, layout, keyboardOpen, typeVersion, hostHeader = false, onBack, onBotMenu, onTogglePanel, onStart, onAttachNative, providerEntry, providers, profiles, providerControls, onRefreshProviders, onSaveProfile, onDeleteProfile, onSetOptions, draftOverride, onDraftOverride, onConfigureChat, supportsProviderSwitching, stagedSwitch, onStageSwitch, onSwitchProvider, forkId, onFork, nativeChat, onExitTemporaryNative, onClientCommand, onOpenChat, onOpenBotChat, onOpenInPaseo, drift, onNewChat, onOpenAgentInPaseo }: ChatPaneProps) {
  const t = useStrings(surfaceStrings);
  const subagents = useChatSubagents(host, chatId, active);
  const running = chat.agent?.status === "running" || chat.agent?.status === "initializing";
  const empty = chat.entries.length === 0 && !chat.loading && !chat.error && (chat.agent?.pendingPermissions.length ?? 0) === 0;
  const title = chatId ? displayTitle(chat.agent?.title) : t("chat.newChat");
  const useNative = nativeChat && !!chatId;
  const canFind = !useNative && chatId !== null && !empty;
  const toast = useToast();
  const saved = useMessageBookmarks(bot.id, host.key, chatId);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [revealBookmark, setRevealBookmark] = useState(() => pendingBookmarkReveal(host.key, bot.id, chatId));
  useEffect(() => { takeBookmarkReveal(host.key, bot.id, chatId); }, [host.key, bot.id, chatId]);
  const [findOpen, setFindOpen] = useState(false);
  const draftStore = useDraftStore();
  const [stepsLevel, setStepsLevel] = useAgentStepsLevel();
  useEffect(() => setFindOpen(false), [chatId]);
  // ⌘F / Ctrl+F finds in the open chat on the desktop.
  useEffect(() => (canFind ? listenForFind(() => setFindOpen(true)) : undefined), [canFind]);
  const useDraft = async (text: string) => {
    try { await insertDraftText(draftStore, composerDraftKey(host.key, bot.id, chatId), text); }
    catch (error) { toast.error(errorText(error)); }
  };
  const openBookmark = (bookmark: MessageBookmark) => {
    setBookmarksOpen(false);
    setFindOpen(false);
    if (bookmark.chatId === chatId) setRevealBookmark(bookmark);
    else { requestBookmarkReveal(bookmark); onOpenChat(bookmark.chatId); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <Header
        colors={colors}
        hostHeader={hostHeader}
        title={title}
        subtitle={bot.name}
        avatar={bot.avatar}
        hostBadge={host.isLocal ? null : host.label}
        compact={layout.compact}
        panelOpen={panelOpen}
        onBack={onBack}
        onMenu={onBotMenu}
        onTogglePanel={onTogglePanel}
        onFind={canFind ? () => setFindOpen((open) => !open) : undefined}
        onBookmarks={useNative ? undefined : () => setBookmarksOpen(true)}
      />
      {useNative ? (
        <>
          {onExitTemporaryNative ? (
            <View
              testID="bots-temporary-native-bar"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingHorizontal: 12,
                paddingVertical: layout.compact ? 6 : 4,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
                backgroundColor: colors.surface1,
              }}
            >
              <Text numberOfLines={1} style={{ flex: 1, fontSize: ui(12), color: colors.foregroundMuted }}>
                {t("chat.temporaryNativeHint")}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("chat.backToBotsChat")}
                onPress={onExitTemporaryNative}
                hitSlop={6}
                style={({ pressed }) => ({
                  flexShrink: 0,
                  minHeight: layout.compact ? 32 : 26,
                  paddingHorizontal: 10,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: pressed ? colors.surface2 : colors.surface0,
                  justifyContent: "center",
                })}
              >
                <Text style={{ fontSize: ui(12), fontWeight: "500", color: colors.foreground }}>
                  {t("chat.backToBotsChat")}
                </Text>
              </Pressable>
            </View>
          ) : null}
          <AgentChat testID={NATIVE_CHAT_TEST_ID} key={chatId} agentId={chatId} hostId={host.key} />
        </>
      ) : (
      <View testID={CUSTOM_CHAT_TEST_ID} style={{ flex: 1, minHeight: 0 }}>
      {chatId === null || (empty && !revealBookmark) ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 }}>
          <Avatar avatar={bot.avatar} size={56} />
          <Text style={{ color: colors.foreground, fontSize: ui(18), fontWeight: "500" }}>{bot.name}</Text>
          {bot.description ? (
            <Text style={{ color: colors.foregroundMuted, fontSize: ui(14), textAlign: "center", maxWidth: 420 }}>{bot.description}</Text>
          ) : null}
        </View>
      ) : !streamMounted ? (
        <View style={{ flex: 1 }} />
      ) : (
        <ChatStream key={chatId} colors={colors} theme={theme} chat={chat} api={host.api} agentId={chatId} compact={layout.compact} platform={layout.platform} typeVersion={typeVersion} playAudio={playAudio} onOpenChat={onOpenChat} onOpenBotChat={onOpenBotChat} onOpenInPaseo={onOpenInPaseo} voice={bot.voice} findOpen={findOpen} onCloseFind={() => setFindOpen(false)} onUseDraft={(text) => void useDraft(text)}
          keyboardOpen={keyboardOpen}
          onFork={onFork}
          onQuote={(row) => { try { void useDraft(quoteMessage(row.text, row.kind)); } catch (error) { toast.error(errorText(error)); } }}
          bookmarkedRows={saved.savedRows}
          onBookmark={saved.ready ? (row, keep) => void saved.change({ botId: bot.id, hostId: host.key, chatId, rowKey: row.key, role: row.kind, chatTitle: title.slice(0, 200), messageAt: row.timestamp, createdAt: new Date().toISOString() }, keep) : undefined}
          revealBookmark={revealBookmark} onRevealComplete={() => setRevealBookmark(null)}
          stepsLevel={stepsLevel}
          {...(host.isLocal ? { botId: bot.id } : {})} />
      )}
      {chatId !== null ? (
        <SubagentsTrack
          colors={colors}
          host={host}
          chatId={chatId}
          subagents={subagents.data ?? []}
          compact={layout.compact}
          onOpenAgentInPaseo={onOpenAgentInPaseo}
        />
      ) : null}
      {drift && chatId ? <DriftNotice key={`${chatId}:${drift.provider}:${drift.setup}`} colors={colors} drift={drift} onNewChat={onNewChat} /> : null}
      <Composer
        onActivity={onActivity}
        colors={colors}
        bot={bot}
        host={host}
        agentId={chatId}
        agent={chat.agent}
        providerEntry={providerEntry}
        providers={providers}
        profiles={profiles}
        providerControls={providerControls}
        onRefreshProviders={onRefreshProviders}
        onSaveProfile={onSaveProfile}
        onDeleteProfile={onDeleteProfile}
        onSetOptions={onSetOptions}
        draftOverride={draftOverride}
        onDraftOverride={onDraftOverride}
        onConfigureChat={onConfigureChat}
        supportsProviderSwitching={supportsProviderSwitching}
        stagedSwitch={stagedSwitch}
        onStageSwitch={onStageSwitch}
        onSwitchProvider={onSwitchProvider}
        stepsLevel={stepsLevel}
        onStepsLevelChange={setStepsLevel}
        running={running}
        active={active}
        layout={layout}
        keyboardOpen={keyboardOpen}
        onStart={onStart}
        historyEntries={chatId ? chat.entries : undefined}
        onOptimisticSend={chat.addPendingMessage}
        onOptimisticRollback={chat.removePendingMessage}
        onSent={chat.syncNow}
        forkId={forkId}
        onAttachNative={onAttachNative}
        onOpenInPaseo={onOpenInPaseo}
        onClientCommand={onClientCommand}
      />
      </View>
      )}
      {bookmarksOpen ? <BookmarksSheet colors={colors} botName={bot.name} bookmarks={saved.bookmarks} onOpen={openBookmark} onRemove={(bookmark) => void saved.change(bookmark, false)} onClose={() => setBookmarksOpen(false)} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- header

interface HeaderProps {
  colors: Colors;
  title: string;
  subtitle: string;
  /** Host label when the bot runs on another host (Paseo shows it as a badge in the subtitle). */
  hostBadge: string | null;
  compact: boolean;
  panelOpen: boolean;
  hostHeader?: boolean;
  /** The bot's picture for the phone toolbar, where Paseo's header already names the chat. */
  avatar?: Bot["avatar"];
  onBack?(): void;
  onMenu(anchor: LayoutRectangle | null): void;
  onTogglePanel(): void;
  /** Opens or closes find in chat; absent while there's nothing to find. */
  onFind?: () => void;
  onBookmarks?(): void;
}

// Paseo's workspace header (components/headers/screen-header.tsx, workspace-screen.tsx):
// 36 high on desktop with the title (weight 300) and project name inline; 56 on phones
// with the title (weight 400) over a 12pt subtitle row. Icon buttons are 26 (desktop) or
// 32 (phones) with 16pt glyphs; the back arrow is Paseo's BackHeader (ArrowLeft 20, 44pt box).
function Header({ colors, title, subtitle, hostBadge, compact, panelOpen, onBack, onMenu, onTogglePanel, onFind, onBookmarks, hostHeader, avatar }: HeaderProps) {
  const t = useStrings(surfaceStrings);
  const tokens = nativeTokens(colors);
  const menuButton = useRef<View>(null);
  const openMenu = () => void measureAnchor(menuButton).then(onMenu);
  const separator = <Text style={{ fontSize: ui(12), color: tokens.foregroundExtraMuted }}> · </Text>;
  if (compact && hostHeader) {
    // Paseo's header above names the chat and leads back; this toolbar is the bot and its actions,
    // with Paseo's 44pt touch targets. The bot opens its settings, like a contact in a messenger.
    return (
      <View style={{ height: 48, flexDirection: "row", alignItems: "center", gap: 2, paddingLeft: onBack ? 4 : 8, paddingRight: 4, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface0 }}>
        {onBack ? <HeaderButton colors={colors} compact touch icon="ArrowLeft" label={t("chat.backToBots")} onPress={onBack} /> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("chat.showSettings")}
          onPress={onTogglePanel}
          style={({ pressed }) => ({ flexShrink: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 8, borderRadius: 8, backgroundColor: pressed ? tokens.interactionHighlight : "transparent" })}
        >
          {avatar ? <Avatar avatar={avatar} size={26} /> : null}
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: ui(15), fontWeight: "500", color: colors.foreground }}>
            {subtitle}
            {hostBadge ? <Text style={{ fontWeight: "400", color: colors.foregroundMuted }}>{` · ${hostBadge}`}</Text> : null}
          </Text>
          <Icon name="ChevronRight" size={16} color={colors.foregroundMuted} />
        </Pressable>
        <View style={{ flex: 1 }} />
        {onFind ? <HeaderButton colors={colors} compact touch icon="Search" label={t("chat.find")} onPress={onFind} /> : null}
        {onBookmarks ? <HeaderButton colors={colors} compact touch icon="Bookmark" label={t("chat.saved")} onPress={onBookmarks} /> : null}
        <View ref={menuButton} collapsable={false}>
          <HeaderButton colors={colors} compact touch icon="Ellipsis" label={t("chat.botActions")} onPress={openMenu} />
        </View>
      </View>
    );
  }
  return (
    <View style={{ height: compact ? (hostHeader ? 44 : 56) : 36, flexDirection: "row", alignItems: "center", gap: compact ? 4 : 8, paddingHorizontal: compact ? (hostHeader ? 12 : 4) : 12, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface0 }}>
      {onBack && !hostHeader ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("chat.backToBots")}
          onPress={onBack}
          style={({ pressed }) => ({ padding: compact ? 12 : 8, borderRadius: 8, backgroundColor: pressed ? tokens.interactionHighlight : "transparent" })}
        >
          <Icon name="ArrowLeft" size={20} color={colors.foregroundMuted} />
        </Pressable>
      ) : null}
      {compact ? (
        <View style={{ flexShrink: 1, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontSize: ui(14), fontWeight: "400", color: colors.foreground }}>
            {title}
          </Text>
          {hostHeader ? null : <Text numberOfLines={1} style={{ fontSize: ui(12), color: colors.foregroundMuted }}>
            {subtitle}
            {hostBadge ? separator : null}
            {hostBadge}
          </Text>}
        </View>
      ) : (
        <>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: ui(14), fontWeight: "300", color: colors.foreground }}>
            {title}
          </Text>
          {subtitle !== title ? (
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: ui(14), color: colors.foregroundMuted }}>
              {subtitle}
              {hostBadge ? ` · ${hostBadge}` : ""}
            </Text>
          ) : null}
        </>
      )}
      {compact ? null : (
        <View ref={menuButton} collapsable={false}>
          <HeaderButton colors={colors} compact={false} icon="Ellipsis" label={t("chat.botActions")} onPress={openMenu} />
        </View>
      )}
      <View style={{ flex: 1 }} />
      {compact ? (
        <View ref={menuButton} collapsable={false}>
          <HeaderButton colors={colors} compact icon="Ellipsis" label={t("chat.botActions")} onPress={openMenu} />
        </View>
      ) : null}
      {onFind ? <HeaderButton colors={colors} compact={compact} icon="Search" label={t("chat.find")} onPress={onFind} /> : null}
      {onBookmarks ? <HeaderButton colors={colors} compact={compact} icon="Bookmark" label={t("chat.saved")} onPress={onBookmarks} /> : null}
      {/* On desktop the open panel owns its close button, so the toggle hides (workspace-explorer-toggle.tsx). */}
      {compact || !panelOpen ? (
        <HeaderButton colors={colors} compact={compact} icon="PanelRight" label={t("chat.showSettings")} expanded={panelOpen} onPress={onTogglePanel} />
      ) : null}
    </View>
  );
}
