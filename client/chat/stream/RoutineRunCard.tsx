import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import type { RoutineRunCard as RunCard } from "../../../shared/rpc";
import { relativeTime } from "../../../shared/time";
import { StatusBadge, type BadgeVariant } from "../../panel/controls";
import { ui } from "../../typography";
import { CardButton } from "./ui";
import { useStrings } from "../../i18n";
import { chatStrings } from "../../i18n/chat";

type Colors = PluginTheme["colors"];

const STATUS = {
  running: { label: "routineRun.running", variant: "muted" },
  succeeded: { label: "routineRun.done", variant: "success" },
  failed: { label: "routineRun.failed", variant: "error" },
  canceled: { label: "routineRun.stopped", variant: "muted" },
  "skipped-busy": { label: "routineRun.skipped", variant: "muted" },
  "skipped-missed": { label: "routineRun.missed", variant: "warning" },
} as const satisfies Record<RunCard["status"], { label: string; variant: BadgeVariant }>;

const TRIGGER = { schedule: "routineRun.onSchedule", manual: "routineRun.manual", webhook: "routineRun.webhook" } as const satisfies Record<RunCard["trigger"], string>;

/**
 * A routine run's result in the chat the routine reports to (OpenMausBot's
 * RoutineRunCard): the scheduler posts it when the run starts and replaces it
 * when the run ends. `onOpenChat` is only there where the app can navigate.
 */
export function RoutineRunCard({ colors, card, onOpenChat }: { colors: Colors; card: RunCard; onOpenChat?: (agentId: string) => void }) {
  const t = useStrings(chatStrings);
  const status = STATUS[card.status];
  const agentId = card.agentId;
  return (
    <View style={{ marginVertical: 12, padding: 12, borderRadius: 8, borderWidth: 1, backgroundColor: colors.surface1, borderColor: colors.border, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 24 }}>
        <Icon name="CalendarClock" size={16} color={colors.foregroundMuted} />
        <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: ui(14), lineHeight: 22 }}>
          {card.routineName}
        </Text>
        <StatusBadge colors={colors} label={t(status.label)} variant={status.variant} />
      </View>
      <Text style={{ color: colors.foregroundMuted, fontSize: ui(13) }}>{`${new Date(card.scheduledFor).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} · ${t(TRIGGER[card.trigger])} · ${relativeTime(card.scheduledFor)}`}</Text>
      {card.output || card.error ? (
        <Text numberOfLines={6} style={{ color: card.error ? colors.statusDanger : colors.foreground, fontSize: ui(14), lineHeight: 20 }}>
          {card.error ?? card.output}
        </Text>
      ) : null}
      {onOpenChat && agentId ? (
        <View style={{ flexDirection: "row" }}>
          <CardButton colors={colors} label={t("routineRun.openRun")} icon="ArrowUpRight" onPress={() => onOpenChat(agentId)} />
        </View>
      ) : null}
    </View>
  );
}
