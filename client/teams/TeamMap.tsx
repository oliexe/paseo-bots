import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { Bot, BotGroup } from "../../shared/bot";
import { groupBots } from "../../shared/groups";
import { aggregateBuckets, chatBucket } from "../../shared/sidebar";
import { Avatar, TeamLogo } from "../Avatar";
import { useBotChats, useBotHost, type LocalHost } from "../data";
import { CONTENT_MAX_WIDTH, nativeTokens, useHover } from "../native";
import { Button } from "../panel/controls";
import { ui } from "../typography";
import { tooltip } from "../ui/Tooltip";
import { HeaderButton } from "../ui/HeaderButton";
import { useStrings } from "../i18n";
import { surfaceStrings } from "../i18n/surface";
import { teamStrings } from "../i18n/teams";

type Colors = PluginTheme["colors"];

/**
 * OpenMausBot's team map: a tile per team with its Chief of Staff, an arrow,
 * and the members, each card showing what the bot is doing. Bots without a
 * team come last. Pressing a card opens the bot.
 */
export function TeamMap({
  colors,
  groups,
  bots,
  localHost,
  compact,
  hostHeader = false,
  bottomInset,
  sidebarOpen,
  onToggleSidebar,
  onBack,
  onNewTeam,
  onTeamFile,
  onEditTeam,
  onOpenBot,
}: {
  colors: Colors;
  groups: readonly BotGroup[];
  bots: readonly Bot[];
  localHost: LocalHost;
  compact: boolean;
  hostHeader?: boolean;
  /** The home indicator on phones. */
  bottomInset: number;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  onBack?: () => void;
  onNewTeam(): void;
  onTeamFile(): void;
  onEditTeam(group: BotGroup): void;
  onOpenBot(bot: Bot): void;
}) {
  const t = useStrings(teamStrings);
  const surfaceT = useStrings(surfaceStrings);
  const tokens = nativeTokens(colors);
  const live = bots.filter((bot) => !bot.archived);
  const teamed = new Set(groups.flatMap((group) => [...group.memberIds, ...(group.leadId ? [group.leadId] : [])]));
  const loose = live.filter((bot) => !teamed.has(bot.id));
  const card = (bot: Bot, lead = false) => <BotCard key={bot.id} colors={colors} bot={bot} lead={lead} localHost={localHost} onPress={() => onOpenBot(bot)} />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View style={{ height: compact ? 56 : 36, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: compact ? 4 : onToggleSidebar ? 8 : 12, paddingRight: compact ? 4 : 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        {!compact && onToggleSidebar ? (
          <HeaderButton
            colors={colors}
            compact={false}
            icon="PanelLeft"
            label={sidebarOpen ? surfaceT("chat.hideSidebar") : surfaceT("chat.showSidebar")}
            expanded={sidebarOpen}
            onPress={onToggleSidebar}
          />
        ) : null}
        {onBack && !hostHeader ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("backToBots")} {...tooltip(t("backToBots"), "bottom")} onPress={onBack} style={({ pressed }) => ({ padding: 12, borderRadius: 8, backgroundColor: pressed ? tokens.interactionHighlight : "transparent" })}>
            <Icon name="ArrowLeft" size={20} color={colors.foregroundMuted} />
          </Pressable>
        ) : null}
        {hostHeader ? null : <Text style={{ fontSize: ui(14), fontWeight: "300", color: colors.foreground }}>{t("map.title")}</Text>}
        {compact ? null : <Text numberOfLines={1} style={{ flexShrink: 1, minWidth: 0, fontSize: ui(14), color: colors.foregroundMuted }}>{t("map.subtitle")}</Text>}
        <View style={{ flex: 1 }} />
        <Button colors={colors} variant="ghost" label={t("teamFile")} icon="ArrowLeftRight" onPress={onTeamFile} />
        <Button colors={colors} variant="ghost" label={t("newTeam")} icon="Plus" onPress={onNewTeam} />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: compact ? 16 : 24, paddingBottom: (compact ? 16 : 24) + bottomInset, alignItems: "center" }}>
        <View style={{ width: "100%", maxWidth: CONTENT_MAX_WIDTH, gap: 16 }}>
          {groups.length === 0 ? (
            <View style={{ padding: 24, borderRadius: 12, backgroundColor: colors.surface1, alignItems: "center", gap: 12 }}>
              <Text style={{ fontSize: ui(14), color: colors.foreground }}>{t("map.empty")}</Text>
              <Text style={{ fontSize: ui(14), color: colors.foregroundMuted, textAlign: "center", maxWidth: 420 }}>
                {t("map.emptyInfo")}
              </Text>
              <Button colors={colors} variant="default" label={t("newTeam")} icon="Plus" onPress={onNewTeam} />
            </View>
          ) : null}
          {groups.map((group) => {
            const { lead, members } = groupBots(group, live);
            return (
              <Tile key={group.id} colors={colors} logo={<TeamLogo group={group} size={24} />} title={group.name || t("untitled")} meta={t("bots", { count: members.length + (lead ? 1 : 0) })} onEdit={() => onEditTeam(group)}>
                <View style={compact ? { gap: 8 } : { flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <View style={compact ? undefined : { width: 240 }}>
                    {lead ? card(lead, true) : <Placeholder colors={colors} text={t("map.noLead")} />}
                  </View>
                  <View style={{ alignItems: "center" }}>
                    <Icon name={compact ? "ArrowDown" : "ArrowRight"} size={16} color={colors.foregroundMuted} />
                  </View>
                  <View style={{ flex: compact ? undefined : 1, gap: 8 }}>{members.length ? members.map((bot) => card(bot)) : <Placeholder colors={colors} text={t("map.noMembers")} />}</View>
                </View>
              </Tile>
            );
          })}
          {groups.length > 0 && loose.length > 0 ? (
            <Tile colors={colors} title={t("map.loose")} meta={t("bots", { count: loose.length })}>
              <View style={{ gap: 8 }}>{loose.map((bot) => card(bot))}</View>
            </Tile>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

function Tile({ colors, logo, title, meta, onEdit, children }: { colors: Colors; logo?: ReactNode; title: string; meta: string; onEdit?: () => void; children: ReactNode }) {
  const t = useStrings(teamStrings);
  return (
    <View style={{ padding: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface1, gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {logo}
        <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: ui(14), color: colors.foreground }}>
          {title}
        </Text>
        <Text style={{ fontSize: ui(12), color: colors.foregroundMuted }}>{meta}</Text>
        <View style={{ flex: 1 }} />
        {onEdit ? <Button colors={colors} variant="ghost" label={t("edit")} icon="Pencil" onPress={onEdit} /> : null}
      </View>
      {children}
    </View>
  );
}

function Placeholder({ colors, text }: { colors: Colors; text: string }) {
  return (
    <View style={{ minHeight: 56, borderRadius: 8, borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, alignItems: "center", justifyContent: "center", padding: 12 }}>
      <Text style={{ fontSize: ui(12), color: colors.foregroundMuted }}>{text}</Text>
    </View>
  );
}

const STATUS: Partial<Record<ReturnType<typeof chatBucket>, { label: "map.working" | "map.waiting" | "map.waitingOnAgents" | "map.failed"; color: (colors: Colors) => string }>> = {
  running: { label: "map.working", color: (colors) => colors.statusSuccess },
  waiting: { label: "map.waitingOnAgents", color: (colors) => nativeTokens(colors).statusDotRunning },
  needs_input: { label: "map.waiting", color: (colors) => colors.statusWarning },
  failed: { label: "map.failed", color: (colors) => colors.statusDanger },
};

function BotCard({ colors, bot, lead, localHost, onPress }: { colors: Colors; bot: Bot; lead: boolean; localHost: LocalHost; onPress(): void }) {
  const t = useStrings(teamStrings);
  const host = useBotHost(bot.hostId, localHost);
  const chats = useBotChats(host, bot);
  const status = STATUS[aggregateBuckets((chats.data ?? []).map(chatBucket))];
  const { hovered, hoverProps } = useHover();
  const agent = [bot.provider, bot.model].filter(Boolean).join(" · ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("map.open", { name: bot.name })}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed ? colors.surface2 : hovered ? colors.surface2 : colors.surface0,
      })}
    >
      <Avatar avatar={bot.avatar} size={32} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: ui(14), color: colors.foreground }}>
            {bot.name}
          </Text>
          {lead ? <Icon name="Crown" size={12} color={colors.foregroundMuted} /> : null}
        </View>
        {bot.title ? (
          <Text numberOfLines={1} style={{ fontSize: ui(12), color: colors.foregroundMuted }}>
            {bot.title}
          </Text>
        ) : null}
        {agent ? (
          <Text numberOfLines={1} style={{ fontSize: ui(12), color: colors.foregroundMuted }}>
            {agent}
          </Text>
        ) : null}
      </View>
      {status ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: status.color(colors) }} />
          <Text style={{ fontSize: ui(12), color: colors.foregroundMuted }}>{t(status.label)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
