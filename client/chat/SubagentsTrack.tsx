import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { displayTitle } from "../../shared/chat";
import { chatBucket, type ChatBucket } from "../../shared/sidebar";
import { ChatStatusSlot } from "../BotSidebar";
import type { BotHost } from "../data";
import { useStrings } from "../i18n";
import { chatStrings } from "../i18n/chat";
import { surfaceStrings } from "../i18n/surface";
import { CONTENT_MAX_WIDTH, errorText, nativeTokens, useHover, type NativeTokens } from "../native";
import type { PaseoAgent } from "../paseo";
import { stopAgent } from "../stop-agent";
import { ui } from "../typography";
import { tooltip } from "../ui/Tooltip";
import { canStopSubagent, isDetachedSubagent, subagentModelLabel, summarizeSubagents } from "./subagents-logic";

type Colors = PluginTheme["colors"];

export interface SubagentsTrackProps {
  colors: Colors;
  host: BotHost;
  chatId: string | null;
  subagents: readonly PaseoAgent[];
  compact: boolean;
  onOpenAgentInPaseo?(agentId: string): void;
}

/**
 * Collapsible subagents summary bar rendered above the composer when the active
 * bot chat has delegated child agents (including background ones hidden elsewhere).
 */
export function SubagentsTrack({ colors, host, chatId, subagents, compact, onOpenAgentInPaseo }: SubagentsTrackProps) {
  const t = useStrings(chatStrings);
  const toast = useToast();
  const queryClient = useQueryClient();
  const tokens = nativeTokens(colors);
  const [expanded, setExpanded] = useState(false);
  const [stoppingIds, setStoppingIds] = useState<ReadonlySet<string>>(() => new Set());
  const stoppingRef = useRef(new Set<string>());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    setExpanded(false);
  }, [chatId]);

  const summary = useMemo(() => summarizeSubagents(subagents), [subagents]);
  if (subagents.length === 0) return null;

  const hasStoppable = !!host.api && subagents.some(canStopSubagent);

  const totalLabel = summary.total === 1 ? t("subagents.one") : t("subagents.many", { count: summary.total });
  const summaryText =
    summary.counts.length === 1 && summary.counts[0]!.count === summary.total
      ? `${totalLabel} · ${t(`subagents.status.${summary.counts[0]!.bucket}`)}`
      : summary.counts.length > 0
        ? [totalLabel, ...summary.counts.map((entry) => t(`subagents.statusCount.${entry.bucket}`, { count: entry.count }))].join(" · ")
        : totalLabel;

  const handleStop = async (agentId: string) => {
    if (!host.api || stoppingRef.current.has(agentId)) return;
    stoppingRef.current.add(agentId);
    setStoppingIds(new Set(stoppingRef.current));
    try {
      await stopAgent(host.api, agentId);
      void queryClient.invalidateQueries({ queryKey: ["paseo-bots", "subagents", host.key, chatId] });
      void queryClient.invalidateQueries({ queryKey: ["paseo-bots", "chats"] });
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      stoppingRef.current.delete(agentId);
      if (mounted.current) setStoppingIds(new Set(stoppingRef.current));
    }
  };

  return (
    <View style={{ width: "100%", alignItems: "center", paddingHorizontal: 16, paddingBottom: 8 }}>
      <View style={{ width: "100%", maxWidth: CONTENT_MAX_WIDTH }}>
        {!expanded ? (
          <TrackPill
            colors={colors}
            tokens={tokens}
            compact={compact}
            bucket={summary.bucket}
            summaryText={summaryText}
            onExpand={() => setExpanded(true)}
          />
        ) : (
          <View
            style={{
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface1,
              overflow: "hidden",
            }}
          >
            <TrackHeader
              colors={colors}
              tokens={tokens}
              compact={compact}
              bucket={summary.bucket}
              summaryText={summaryText}
              onCollapse={() => setExpanded(false)}
            />
            <ScrollView style={{ maxHeight: compact ? 220 : 280 }} keyboardShouldPersistTaps="handled">
              {subagents.map((agent, index) => (
                <SubagentRow
                  key={agent.id}
                  colors={colors}
                  tokens={tokens}
                  agent={agent}
                  compact={compact}
                  divided={index > 0}
                  canStop={!!host.api && canStopSubagent(agent)}
                  reserveStopSlot={hasStoppable}
                  stopping={stoppingIds.has(agent.id)}
                  onOpen={onOpenAgentInPaseo ? () => onOpenAgentInPaseo(agent.id) : undefined}
                  onStop={() => void handleStop(agent.id)}
                />
              ))}
            </ScrollView>
          </View>
        )}
      </View>
    </View>
  );
}

function TrackPill({ colors, tokens, compact, bucket, summaryText, onExpand }: { colors: Colors; tokens: NativeTokens; compact: boolean; bucket: ChatBucket; summaryText: string; onExpand(): void }) {
  const t = useStrings(chatStrings);
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${summaryText} · ${t("subagents.expand")}`}
      accessibilityState={{ expanded: false }}
      onPress={onExpand}
      {...hoverProps}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        maxWidth: "100%",
        minHeight: compact ? 32 : 28,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed || hovered ? colors.surface2 : colors.surface1,
        paddingHorizontal: 10,
        paddingVertical: 4,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
      })}
    >
      <ChatStatusSlot colors={colors} tokens={tokens} bucket={bucket} />
      <Text
        numberOfLines={1}
        style={{
          flexShrink: 1,
          fontSize: ui(12),
          fontWeight: "500",
          color: bucket === "done" ? colors.foregroundMuted : colors.foreground,
        }}
      >
        {summaryText}
      </Text>
      <Icon name="ChevronUp" size={13} color={hovered ? colors.foreground : colors.foregroundMuted} />
    </Pressable>
  );
}

function TrackHeader({ colors, tokens, compact, bucket, summaryText, onCollapse }: { colors: Colors; tokens: NativeTokens; compact: boolean; bucket: ChatBucket; summaryText: string; onCollapse(): void }) {
  const t = useStrings(chatStrings);
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${summaryText} · ${t("subagents.collapse")}`}
      accessibilityState={{ expanded: true }}
      onPress={onCollapse}
      {...hoverProps}
      style={({ pressed }) => ({
        minHeight: compact ? 40 : 34,
        paddingHorizontal: 12,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        backgroundColor: pressed || hovered ? colors.surface2 : colors.surface1,
      })}
    >
      <ChatStatusSlot colors={colors} tokens={tokens} bucket={bucket} />
      <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: ui(12), fontWeight: "500", color: colors.foreground }}>
        {summaryText}
      </Text>
      <Icon name="ChevronDown" size={14} color={hovered ? colors.foreground : colors.foregroundMuted} />
    </Pressable>
  );
}

interface SubagentRowProps {
  colors: Colors;
  tokens: NativeTokens;
  agent: PaseoAgent;
  compact: boolean;
  divided: boolean;
  canStop: boolean;
  reserveStopSlot: boolean;
  stopping: boolean;
  onOpen?(): void;
  onStop(): void;
}

function SubagentRow({ colors, tokens, agent, compact, divided, canStop, reserveStopSlot, stopping, onOpen, onStop }: SubagentRowProps) {
  const t = useStrings(chatStrings);
  const st = useStrings(surfaceStrings);
  const { hovered, hoverProps } = useHover();
  const { hovered: stopHovered, hoverProps: stopHoverProps } = useHover();
  const bucket = chatBucket(agent);
  const title = displayTitle(agent.title);
  const modelLabel = subagentModelLabel(agent);
  const statusLabel = st(`sidebar.status.${bucket}`);
  const subtitle = [statusLabel, isDetachedSubagent(agent) ? t("subagents.detached") : null, modelLabel].filter(Boolean).join(" · ");

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingLeft: 8,
        paddingRight: reserveStopSlot ? 6 : 8,
        minHeight: compact ? 44 : 38,
        borderTopWidth: divided ? 1 : 0,
        borderTopColor: colors.border,
      }}
    >
      <Pressable
        accessibilityRole={onOpen ? "button" : undefined}
        accessibilityLabel={onOpen ? t("subagents.openInPaseo", { title }) : title}
        disabled={!onOpen}
        onPress={onOpen}
        {...(onOpen ? hoverProps : {})}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingVertical: compact ? 6 : 5,
          paddingHorizontal: 4,
          borderRadius: 6,
          backgroundColor: onOpen && (pressed || hovered) ? tokens.interactionHighlight : "transparent",
        })}
      >
        <ChatStatusSlot colors={colors} tokens={tokens} bucket={bucket} />
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: ui(13), fontWeight: "500", color: colors.foreground }}>
            {title}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: ui(11), color: colors.foregroundMuted }}>
            {subtitle}
          </Text>
        </View>
        {onOpen ? (
          <Icon name="ArrowUpRight" size={14} color={hovered ? colors.foreground : colors.foregroundMuted} />
        ) : null}
      </Pressable>
      {canStop ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={stopping ? t("subagents.stopping") : t("subagents.stop")}
          accessibilityState={{ busy: stopping, disabled: stopping }}
          disabled={stopping}
          hitSlop={6}
          onPress={onStop}
          {...tooltip(stopping ? t("subagents.stopping") : t("subagents.stop"))}
          {...stopHoverProps}
          style={({ pressed }) => ({
            width: compact ? 32 : 26,
            height: compact ? 32 : 26,
            borderRadius: 6,
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            backgroundColor: pressed || stopHovered ? colors.surface2 : "transparent",
          })}
        >
          {stopping ? (
            <ActivityIndicator size="small" color={colors.foregroundMuted} />
          ) : (
            <Icon name="Square" size={11} color={stopHovered ? tokens.statusDotDanger : colors.foregroundMuted} />
          )}
        </Pressable>
      ) : reserveStopSlot ? (
        <View style={{ width: compact ? 32 : 26, flexShrink: 0 }} />
      ) : null}
    </View>
  );
}
