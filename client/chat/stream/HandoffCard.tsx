import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { Markdown, SettingsAction, SettingsCard, SettingsRow, SettingsSection } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import { botSettings } from "../../../shared/bot";
import { handoffStatusRpc, type HandoffCard as Card, type HandoffStatus } from "../../../shared/handoff";
import { errorText } from "../../native";
import { useStrings } from "../../i18n";
import { chatStrings } from "../../i18n/chat";

const STATUS = { running: "handoff.working", permission: "handoff.needsApproval", error: "handoff.failed", finished: "handoff.answered", archived: "handoff.archived" } as const satisfies Record<HandoffStatus["state"], string>;

export function HandoffCard({ card, onOpenChat }: { colors: PluginTheme["colors"]; compact: boolean; card: Card; onOpenChat?(botId: string, chatId: string): void }) {
  const t = useStrings(chatStrings);
  const get = useRpc(handoffStatusRpc);
  const settings = useSettings(botSettings);
  const bot = settings.status === "ready" ? settings.values.bots.find((entry) => entry.id === card.targetBotId) : null;
  const query = useQuery({
    queryKey: ["paseo-bots", "handoff", card.requesterAgentId, card.targetAgentId],
    queryFn: () => get({ requesterAgentId: card.requesterAgentId, targetAgentId: card.targetAgentId }),
    refetchInterval: (state) => {
      if (state.state.data?.status === null) return false;
      const current = state.state.data?.status?.state ?? card.status.state;
      return current === "running" || current === "permission" ? 3000 : false;
    },
  });
  const missing = query.isSuccess && query.data.status === null;
  const state = query.data?.status ?? card.status;
  const status = t(STATUS[state.state]);
  return (
    <SettingsSection title={t("handoff.asked", { bot: bot?.name ?? card.targetName })} info={card.request}>
      <SettingsCard>
        <SettingsRow label={t("common.status")} hint={missing ? t("handoff.unavailable") : query.isError ? t("handoff.statusUnavailable") : state.state === "finished" && !state.reply.trim() ? t("handoff.finished") : status} />
        {state.reply ? <View style={{ padding: 16 }}><Markdown>{state.reply}</Markdown></View> : !missing && !query.isError ? <SettingsRow label={t("handoff.latestReply")} hint={state.state === "permission" ? t("handoff.permissionHint") : state.state === "running" ? t("handoff.runningHint") : state.state === "finished" ? t("handoff.finishedHint") : state.state === "archived" ? t("handoff.archivedHint") : t("handoff.stoppedHint")} /> : null}
        {state.error || query.isError ? <SettingsRow label={t("handoff.conversationError")} error={query.isError ? t("handoff.checkFailed", { error: errorText(query.error) }) : state.error} /> : null}
        {missing ? <SettingsRow label={t("handoff.conversationUnavailable")} hint={t("handoff.originalGone")} /> : null}
        {onOpenChat && !missing ? <SettingsAction label={state.state === "permission" ? t("handoff.reviewPermission") : t("handoff.botConversation")} actionLabel={state.state === "permission" ? t("handoff.reviewRequest") : t("handoff.openConversation")} onPress={() => onOpenChat(card.targetBotId, card.targetAgentId)} /> : null}
        {query.isError ? <SettingsAction label={t("handoff.checkStatus")} actionLabel={t("common.checkAgain")} onPress={() => void query.refetch()} /> : null}
      </SettingsCard>
    </SettingsSection>
  );
}
