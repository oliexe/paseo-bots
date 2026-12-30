import type { PluginClientContext, PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, type ReactNode } from "react";
import { View } from "react-native";
import { z } from "zod";
import { BotsAutoRenameSettingsScreen } from "./client/AutoRenameSettings";
import { BotsSurface } from "./client/BotsSurface";
import { BOT_SCREENS, hasNavigated, noteNavigation, resolveBotScreen, runBotShortcut } from "./client/screen-navigation";
import { NativeConnectCard } from "./client/chat/stream/ConnectCard";
import { ProposalCard } from "./client/chat/stream/ProposalCard";
import { RoutineRunCard } from "./client/chat/stream/RoutineRunCard";
import { InteractionCard } from "./client/chat/stream/InteractionCard";
import { InteractionRecovery } from "./client/chat/stream/InteractionRecovery";
import { INTERACTION_CARD, InteractionIdSchema, InteractionSchema, interactionIdOf } from "./shared/interaction";
import { HandoffCard } from "./client/chat/stream/HandoffCard";
import { HANDOFF_CARD, HandoffCardSchema } from "./shared/handoff";
import { requestIntent } from "./client/intent";
import { COMPOSER_ACTION_SCOPE, COMPOSER_ACTIONS } from "./client/chat/composer/shortcuts";
import { RoutinesScreen } from "./client/RoutinesScreen";
import { DASHBOARD_SCREEN, PaseoBotsSidebar } from "./client/PaseoSidebar";
import { DashboardScreen } from "./client/DashboardScreen";
import { BackBar } from "./client/library/parts";
import { useTypeScale } from "./client/typography";
import { installTooltips } from "./client/ui/Tooltip";
import { setPluginClient } from "./client/plugin-client";
import { setPluginI18n, tr, useStrings } from "./client/i18n";
import { navStrings } from "./client/i18n/nav";
import { appSignIns } from "./shared/apps";
import { proposalIdOf } from "./shared/proposals";
import { APP_SIGN_IN_CARD, AppSignInSchema, helloRpc, ROUTINE_RUN_CARD, RoutineRunCardSchema } from "./shared/rpc";
import { registerBotLearnCommand } from "./client/learn-command";

/** The plugin's screen, under the id of the sidebar item it replaced so saved links still open it. */
const BOTS_SCREEN = "bots";
/** Opens the first pinned bot's latest chat (#123). Keep the id: saved custom keys refer to it. */
const OPEN_LATEST_BOT_CHAT = "open-latest-bot-chat";

/** A page under Bots. Paseo's header carries the title and, on phones, Back; the page adds its own only where Paseo's can't lead up. */
function BotsPage({ props, title, onBack, children }: { props: PluginScreenProps; title: string; onBack(): void; children: ReactNode }) {
  useTypeScale();
  const t = useStrings(navStrings);
  const ownBack = !props.layout.compact || !hasNavigated();
  return <View style={{ flex: 1, backgroundColor: props.theme.colors.surface0 }}>{ownBack ? <BackBar colors={props.theme.colors} title={props.layout.compact ? t("bots") : title} backLabel={t("backToBots")} onBack={onBack} /> : null}{children}</View>;
}

/** Every plugin navigation goes through here so pages know Paseo's Back has somewhere to go. */
function opener(client: PluginClientContext) {
  return (input: Parameters<PluginClientContext["openScreen"]>[0]) => {
    noteNavigation();
    return client.openScreen(input);
  };
}

function registerBotScreen(client: PluginClientContext, definition: typeof BOT_SCREENS[number]) {
  const { id, title } = definition;
  function BotScreenPage(props: PluginScreenProps) {
    const screen = resolveBotScreen(id, props.params);
    return <BotsSurface key={`${props.host.id}:${screen}`} {...props} screen={screen} openScreen={opener(client)} />;
  }
  client.addScreen({
    id,
    title: (params) => resolveBotScreen(id, params) === "bots" ? navStrings.message("bots") : params.title || navStrings.message(title),
    Component: BotScreenPage,
  });
}

export default function contribute(client: PluginClientContext) {
  // Chat cards play audio through the client context, which only exists here.
  setPluginClient(client);
  // UI text follows Paseo's app language (client/i18n.ts).
  setPluginI18n(client.i18n);
  // Hands the daemon side its Paseo API so bot routines can run.
  void client.rpc(helloRpc, {}).catch(() => {});
  const removeTooltips = installTooltips();
  for (const screen of BOT_SCREENS) {
    registerBotScreen(client, screen);
  }
  client.addSidebarHeaderItem({ id: "bots", title: navStrings.message("bots"), Component: PaseoBotsSidebar });
  const backToBots = () => opener(client)({ screenId: BOTS_SCREEN });
  // Existing open tabs/bookmarks from the removed settings page return to Bots.
  function PreviousSettingsRoute() {
    useEffect(() => { void backToBots(); }, []);
    return null;
  }
  client.addScreen({ id: "bot-preferences", title: navStrings.message("bots"), Component: PreviousSettingsRoute });
  client.addScreen({ id: "bot-routines", title: navStrings.message("routines"), Component: (props) => <BotsPage props={props} title={tr(navStrings, "routines")} onBack={backToBots}><RoutinesScreen {...props} openScreen={opener(client)} /></BotsPage> });
  client.addScreen({ id: DASHBOARD_SCREEN, title: navStrings.message("dashboard"), Component: (props) => <DashboardScreen {...props} openScreen={opener(client)} /> });
  client.addSettingsScreen?.({ id: "preferences", title: navStrings.message("bots"), icon: "Bot", Component: BotsAutoRenameSettingsScreen });
  client.addCommandCenterItem({
    id: "open-bots",
    title: navStrings.message("commands.openBots"),
    icon: "Bot",
    keywords: ["bot", "assistant", "persona"],
    context: "global",
    onSelect({ openScreen }) {
      noteNavigation();
      openScreen({ screenId: BOTS_SCREEN });
    },
  });
  client.addCommandCenterItem({
    id: "open-bots-dashboard",
    title: navStrings.message("commands.openDashboard"),
    icon: "LayoutGrid",
    keywords: ["bot", "bots", "dashboard", "overview"],
    context: "global",
    onSelect({ openScreen }) {
      noteNavigation();
      openScreen({ screenId: DASHBOARD_SCREEN });
    },
  });
  client.addCommandCenterItem({
    id: "new-bot",
    title: navStrings.message("commands.newBot"),
    icon: "Plus",
    keywords: ["bot", "create", "assistant"],
    context: "global",
    onSelect({ openScreen }) {
      requestIntent({ kind: "new-bot" });
      noteNavigation();
      openScreen({ screenId: BOTS_SCREEN });
    },
  });
  if (typeof client.addAction === "function") {
    client.addAction({
      id: OPEN_LATEST_BOT_CHAT,
      title: navStrings.message("commands.openLatestBotChat"),
      icon: "Bot",
      context: "global",
      run({ openScreen }) { runBotShortcut(openScreen); },
    });
    client.addAction({
      id: COMPOSER_ACTIONS.modelToggle,
      title: navStrings.message("commands.toggleModelPicker"),
      icon: "Sparkles",
      context: "global",
    });
    client.addAction({
      id: COMPOSER_ACTIONS.effortCycle,
      title: navStrings.message("commands.cycleEffort"),
      icon: "Brain",
      context: "global",
    });
    client.addAction({
      id: COMPOSER_ACTIONS.modeCycle,
      title: navStrings.message("commands.cycleMode"),
      icon: "Shield",
      context: "global",
    });
  }
  if (typeof client.addKeybinding === "function") {
    // A stable id keeps keys people pick in Settings → Shortcuts across versions.
    client.addKeybinding({ id: OPEN_LATEST_BOT_CHAT, action: OPEN_LATEST_BOT_CHAT, combo: "Mod+Alt+B" });
    client.addKeybinding({
      action: COMPOSER_ACTIONS.modelToggle,
      combo: "Mod+/",
      when: { scope: COMPOSER_ACTION_SCOPE },
    });
    client.addKeybinding({
      action: COMPOSER_ACTIONS.effortCycle,
      combo: "Mod+Shift+/",
      when: { scope: COMPOSER_ACTION_SCOPE },
    });
    client.addKeybinding({
      action: COMPOSER_ACTIONS.modeCycle,
      combo: "Shift+Tab",
      when: { scope: COMPOSER_ACTION_SCOPE },
    });
  }
  registerBotLearnCommand(client);
  client.addTimelineTransformer({
    id: "proposals",
    query: { itemType: "tool_call" },
    transform({ item }) {
      const proposalId = proposalIdOf(item);
      return proposalId ? { items: [{ type: "plugin", kind: "proposal", version: 1, data: { proposalId } }] } : undefined;
    },
  });
  client.addTimelineRenderer({
    kind: "proposal",
    version: 1,
    schema: z.object({ proposalId: z.string() }),
    Component: ({ item, theme, layout }) => <ProposalCard colors={theme.colors} compact={layout.compact} proposalId={item.data.proposalId} />,
  });
  // A bot's request to connect an app, in Paseo's view too.
  client.addTimelineTransformer({
    id: "app-sign-ins",
    query: { itemType: "tool_call" },
    transform({ item }) {
      const signIns = appSignIns(item);
      return signIns.length ? { items: signIns.map((data) => ({ type: "plugin", ...APP_SIGN_IN_CARD, data })) } : undefined;
    },
  });
  client.addTimelineRenderer({
    ...APP_SIGN_IN_CARD,
    schema: AppSignInSchema,
    Component: ({ item, agentId, timestamp, theme }) => <NativeConnectCard colors={theme.colors} signIn={item.data} since={timestamp.getTime()} agentId={agentId} />,
  });
  // A routine's results chat opened in Paseo's view shows its run cards too (no navigation there).
  client.addTimelineRenderer({
    ...ROUTINE_RUN_CARD,
    schema: RoutineRunCardSchema,
    Component: ({ item, theme }) => <RoutineRunCard colors={theme.colors} card={item.data} />,
  });
  client.addTimelineRenderer({
    ...INTERACTION_CARD,
    schema: InteractionSchema,
    Component: ({ item, theme, layout }) => <InteractionCard colors={theme.colors} compact={layout.compact} initial={item.data} />,
  });
  client.addTimelineTransformer({ id: "interactive-card-recovery", query: { itemType: "tool_call" }, transform({ item }) {
    const id = interactionIdOf(item);
    return id ? { items: [{ type: "plugin", kind: "interaction-reference", version: 1, data: { id } }] } : undefined;
  } });
  client.addTimelineRenderer({ kind: "interaction-reference", version: 1, schema: z.object({ id: InteractionIdSchema }), Component: ({ item, agentId }) => <InteractionRecovery id={item.data.id} agentId={agentId} /> });
  client.addTimelineRenderer({
    ...HANDOFF_CARD,
    schema: HandoffCardSchema,
    Component: ({ item, theme, layout }) => <HandoffCard colors={theme.colors} compact={layout.compact} card={item.data} onOpenChat={(botId, chatId) => client.openScreen({ screenId: "bot-chat", params: { botId, chatId } })} />,
  });
  return removeTooltips;
}
