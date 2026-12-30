import { openExternalUrl, type PluginSidebarItemProps, type PluginScreenLocation } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, type ComponentType } from "react";
import type { PluginIconProps } from "@getpaseo/plugin";
import { DEFAULT_BOT_LIST_UI, type Bot } from "../shared/bot";
import { aggregateBuckets, chatBucket } from "../shared/sidebar";
import { Avatar } from "./Avatar";
import { ChatStatusSlot } from "./BotSidebar";
import type { BotChat } from "./chat-directory";
import { useBotChats, useBotHost, useChatInvalidation, type BotHost, type LocalHost } from "./data";
import { nativeTokens } from "./native";
import { latestChat, noteNavigation, paseoAgentUrl, pinnedBotScreen, setBotShortcut, shortcutBot } from "./screen-navigation";
import { useBotSettings } from "./useBotSettings";
import { useStrings } from "./i18n";
import { navStrings } from "./i18n/nav";

const BOTS_SCREEN = "bots";
export const DASHBOARD_SCREEN = "bot-dashboard";

/** The Bots screen, or one of its pages about a bot. */
function botOf(current: PluginScreenLocation | null): string | null {
  if (!current || current.screenId === DASHBOARD_SCREEN || (current.screenId !== BOTS_SCREEN && !current.screenId.startsWith("bot-"))) return null;
  return current.params.botId || null;
}

/**
 * Bots in Paseo's own sidebar: the Bots entry, an optional Overview entry, then a row for each bot pinned there, with its
 * avatar and the state of its chats (working, needs you, ready to review). A pinned row opens
 * the bot's latest chat, as a bot shortcut resumes work.
 */
export function PaseoBotsSidebar(props: PluginSidebarItemProps) {
  const { currentScreen, openScreen } = props;
  const { settings } = useBotSettings();
  const ready = settings.status === "ready" ? settings.values : null;
  const pinnedIds = ready?.ui?.sidebarBots ?? DEFAULT_BOT_LIST_UI.sidebarBots;
  const openIn = ready?.ui?.pinnedOpen ?? DEFAULT_BOT_LIST_UI.pinnedOpen;
  const showDashboard = ready?.ui?.showDashboard ?? DEFAULT_BOT_LIST_UI.showDashboard;
  const pinned = useMemo(
    () => (ready ? pinnedIds.map((id) => ready.bots.find((bot) => bot.id === id)).filter((bot): bot is Bot => !!bot && !bot.archived) : []),
    [ready, pinnedIds],
  );
  const openBot = botOf(currentScreen);
  const onDashboard = currentScreen?.screenId === DASHBOARD_SCREEN;
  const onBots = !!currentScreen && !onDashboard && (currentScreen.screenId === BOTS_SCREEN || currentScreen.screenId.startsWith("bot-"));
  const pinnedOpen = !!openBot && pinned.some((bot) => bot.id === openBot);
  const shortcut = ready ? shortcutBot(ready.bots, pinnedIds) : null;
  const t = useStrings(navStrings);
  return (
    <>
      <SidebarRow id="bots" icon="Bot" label={t("bots")} active={onBots && !pinnedOpen} onPress={() => { noteNavigation(); openScreen({ screenId: BOTS_SCREEN }); }} />
      {showDashboard ? (
        <SidebarRow
          id={DASHBOARD_SCREEN}
          icon="LayoutGrid"
          label={t("dashboard")}
          active={onDashboard}
          onPress={() => { noteNavigation(); openScreen({ screenId: DASHBOARD_SCREEN }); }}
        />
      ) : null}
      {pinned.length ? <LiveChats /> : null}
      {shortcut ? <BotShortcut key={shortcut.id} {...props} bot={shortcut} openIn={openIn} /> : null}
      {pinned.map((bot) => (
        <PinnedBotRow key={bot.id} {...props} bot={bot} active={openBot === bot.id} openIn={openIn} />
      ))}
    </>
  );
}

/** Opens a bot's latest chat: in Paseo's own view when chosen and possible, else on the Bots screen. */
function openLatestChat(bot: Bot, host: BotHost, chats: readonly BotChat[], openIn: "bots" | "paseo", currentScreen: PluginScreenLocation | null, openScreen: PluginSidebarItemProps["openScreen"]): void {
  const latest = openIn === "paseo" && host.online ? latestChat(chats) : null;
  // Without a chat yet, the Bots screen starts a new one.
  if (latest) { void openExternalUrl(paseoAgentUrl(host.key, latest.id)); return; }
  const target = pinnedBotScreen(bot, currentScreen, chats);
  if (target) { noteNavigation(); openScreen(target); }
}

/** Backs the "open latest bot chat" keyboard shortcut with the same chat list the pinned row uses. */
function BotShortcut({ host: pluginHost, currentScreen, bot, openIn }: PluginSidebarItemProps & { bot: Bot; openIn: "bots" | "paseo" }) {
  const localHost: LocalHost = useMemo(() => ({ id: pluginHost.id, label: pluginHost.label }), [pluginHost.id, pluginHost.label]);
  const host = useBotHost(bot.hostId, localHost);
  const chats = useBotChats(host, bot);
  const latest = useRef({ bot, host, chats: chats.data ?? [], openIn, currentScreen });
  latest.current = { bot, host, chats: chats.data ?? [], openIn, currentScreen };
  useEffect(() => setBotShortcut((open) => {
    const now = latest.current;
    openLatestChat(now.bot, now.host, now.chats, now.openIn, now.currentScreen, open);
  }), []);
  return null;
}

/** Keeps the pinned bots' chat states current while Bots itself is closed. */
function LiveChats() {
  useChatInvalidation();
  return null;
}

function PinnedBotRow({ theme, host: pluginHost, currentScreen, openScreen, bot, active, openIn }: PluginSidebarItemProps & { bot: Bot; active: boolean; openIn: "bots" | "paseo" }) {
  const localHost: LocalHost = useMemo(() => ({ id: pluginHost.id, label: pluginHost.label }), [pluginHost.id, pluginHost.label]);
  const host = useBotHost(bot.hostId, localHost);
  const chats = useBotChats(host, bot);
  const tokens = nativeTokens(theme.colors);
  const dark = tokens.dark;
  const avatarKey = JSON.stringify(bot.avatar);
  // A component per avatar, so SidebarRow draws the bot's face at the icon's size.
  const icon = useMemo<ComponentType<PluginIconProps>>(() => {
    const avatar = bot.avatar;
    return function BotAvatarIcon({ size }: PluginIconProps) {
      return <Avatar avatar={avatar} size={Math.max(16, size)} dark={dark} />;
    };
  }, [avatarKey, dark]);
  const bucket = aggregateBuckets((chats.data ?? []).map(chatBucket));
  const trailing = host.online && bucket !== "done" ? <ChatStatusSlot colors={theme.colors} tokens={tokens} bucket={bucket} /> : null;
  return (
    <SidebarRow
      id={`bot-${bot.id}`}
      icon={icon}
      label={bot.name}
      active={active}
      trailing={trailing}
      onPress={() => openLatestChat(bot, host, chats.data ?? [], openIn, currentScreen, openScreen)}
    />
  );
}
