import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import type { Bot } from "../../../shared/bot";
import { changeWarnings, describeChange } from "../../../shared/changes";
import type { Proposal, ProposalDecision } from "../../../shared/proposals";
import { describeSchedule, upcomingRuns } from "../../../shared/routines";
import { proposalAcceptRpc, proposalDismissRpc, proposalGetRpc, proposalPrepareRpc } from "../../../shared/rpc";
import { scanSkillText, skillBody } from "../../../shared/skills";
import { skillQueryKey } from "../../library/SkillPage";
import { errorText } from "../../native";
import { Alert } from "../../panel/controls";
import { ui } from "../../typography";
import { useBotSettings } from "../../useBotSettings";
import { decideProposal } from "../proposal-decision";
import { PlanCard } from "./PlanCard";
import { CardButton } from "./ui";
import { tr, useStrings } from "../../i18n";
import { panelStrings } from "../../i18n/panel";
import { chatStrings, chatText } from "../../i18n/chat";

type Colors = PluginTheme["colors"];

const proposalQueryKey = (id: string) => ["paseo-bots", "proposal", id];

const OUTCOME = { pending: "pending", accepted: "approved", dismissed: "rejected" } as const;

/**
 * Something a bot proposed with propose_skill (usually after /learn),
 * propose_routine or propose_changes, laid out like Paseo's plan card with the
 * actions under it. Skills are saved to Skills & Tools as reviewed and turned on
 * for the bot; routines are added to the bot and report back to this chat;
 * setup changes are applied together.
 */
export function ProposalCard({ colors, compact, proposalId }: { colors: Colors; compact: boolean; proposalId: string }) {
  const t = useStrings(chatStrings);
  const get = useRpc(proposalGetRpc);
  const accept = useRpc(proposalAcceptRpc);
  const prepare = useRpc(proposalPrepareRpc);
  const dismiss = useRpc(proposalDismissRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const { settings, latest, commit } = useBotSettings();
  const decisionLock = useRef(false);
  const [busy, setBusy] = useState<"save" | "dismiss" | null>(null);
  const query = useQuery({
    queryKey: proposalQueryKey(proposalId),
    queryFn: () => get({ id: proposalId }),
    refetchInterval: ({ state }) => {
      const current = state.data?.proposal;
      if (current?.notification?.status === "waiting" || current?.notification?.status === "pending") return 3000;
      return current?.status === "pending" && settings.status === "ready" && settings.values.proposalDecisions?.some((entry) => entry.id === proposalId) ? 3000 : false;
    },
  });
  const proposal = query.data?.proposal;

  if (query.isPending) return null;
  if (!proposal) {
    return <Text style={{ marginVertical: 12, fontSize: ui(14), color: colors.foregroundMuted }}>{query.isError ? t("proposal.loadFailed", { error: errorText(query.error) }) : t("proposal.gone")}</Text>;
  }

  const values = settings.status === "ready" ? settings.values : null;
  const bot = values?.bots.find((entry) => entry.id === proposal.botId);
  const view =
    proposal.kind === "skill"
      ? skillView(proposal, bot, !!values?.library?.skills.some((skill) => skill.id === proposal.data.name))
      : proposal.kind === "routine"
        ? routineView(proposal, bot)
        : changesView(proposal);

  const decide = async (status: ProposalDecision) => {
    if (decisionLock.current) return;
    decisionLock.current = true;
    setBusy(status === "accepted" ? "save" : "dismiss");
    try {
      const saved = await decideProposal(proposal, status, {
        values: () => latest.current.status === "ready" ? latest.current.values : null,
        prepare,
        commit,
        complete: async (id, decision) => (await (decision === "accepted" ? accept({ id }) : dismiss({ id }))).proposal,
      });
      if (!saved) return;
      queryClient.setQueryData(proposalQueryKey(proposal.id), { proposal: saved });
      if (saved.kind === "skill" && saved.status === "accepted") void queryClient.invalidateQueries({ queryKey: skillQueryKey(saved.data.name) });
    } catch (error) {
      toast.error(t("proposal.finishFailed", { error: errorText(error) }));
      void query.refetch();
    } finally {
      decisionLock.current = false;
      setBusy(null);
    }
  };
  const receipt = values?.proposalDecisions?.find((entry) => entry.id === proposal.id);

  const footer =
    proposal.status === "pending" ? (
      <>
        {!receipt && view.warnings.length ? <Alert colors={colors} variant="warning" title={t("proposal.checkFirst")} description={view.warnings} /> : null}
        {(receipt ? [t("proposal.receipt")] : view.notes).map((note) => (
          <Text key={note} style={{ fontSize: ui(14), color: colors.foregroundMuted }}>
            {note}
          </Text>
        ))}
        <View style={compact ? { gap: 8, marginTop: 4 } : { gap: 8, marginTop: 4, flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
          {receipt ? <CardButton colors={colors} label={receipt.status === "accepted" ? t("proposal.finishSaving") : t("proposal.finishDismissal")} icon="RefreshCw" primary busy={!!busy || !values} spinning={!!busy} onPress={() => void decide(receipt.status)} /> : <>
            <CardButton colors={colors} label={t("common.dismiss")} icon="X" busy={!!busy || !values} spinning={busy === "dismiss"} onPress={() => void decide("dismissed")} />
            <CardButton colors={colors} label={view.action} icon="Check" primary busy={!!busy || !values} spinning={busy === "save"} onPress={() => void decide("accepted")} />
          </>}
        </View>
      </>
    ) : proposal.notification && proposal.notification.status !== "sent" ? <>
      {proposal.notification.status === "waiting" ? <Text style={{ fontSize: ui(14), color: colors.foregroundMuted }}>{t("proposal.waiting")}</Text> : <Alert colors={colors} variant="warning" title={t("proposal.decisionSaved")} description={proposal.notification.error ?? t("proposal.notNotified")} />}
      {proposal.notification.status !== "unavailable" ? <CardButton colors={colors} label={t("proposal.retryNotification")} icon="RefreshCw" busy={!!busy} spinning={!!busy} onPress={() => void decide(proposal.status === "accepted" ? "accepted" : "dismissed")} /> : null}
    </> : undefined;

  return <PlanCard colors={colors} title={view.titles[proposal.status]} description={view.description} text={view.text} outcome={OUTCOME[proposal.status]} footer={footer} />;
}

interface ProposalView {
  titles: Record<Proposal["status"], string>;
  description: string;
  text: string;
  warnings: string[];
  /** Lines above the buttons while it's pending. */
  notes: string[];
  action: string;
}

function skillView(proposal: Extract<Proposal, { kind: "skill" }>, bot: Bot | undefined, exists: boolean): ProposalView {
  const { name, description, text } = proposal.data;
  return {
    titles: { pending: chatText(exists ? "proposal.skill.updated" : "proposal.skill.new", { name }), accepted: chatText("proposal.skill.saved", { name }), dismissed: chatText("proposal.skill.dismissed", { name }) },
    description,
    text: skillBody(text),
    warnings: scanSkillText(text),
    notes: [exists
      ? bot ? chatText("proposal.skill.replaceForBot", { name, bot: bot.name }) : chatText("proposal.skill.replace", { name })
      : bot ? chatText("proposal.skill.saveForBot", { bot: bot.name }) : chatText("proposal.skill.save")],
    action: chatText(exists ? "proposal.skill.update" : "proposal.skill.saveAction"),
  };
}

function routineView(proposal: Extract<Proposal, { kind: "routine" }>, bot: Bot | undefined): ProposalView {
  const { name, prompt, schedule, sameChat, delivery } = proposal.data;
  const now = new Date();
  const next = upcomingRuns(schedule, now, now, 3);
  const timing =
    schedule.kind === "webhook"
      ? chatText("proposal.routine.webhook")
      : next.length
        ? (() => {
            const times = next.map((at) => at.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })).join(" · ");
            return next.length === 1 ? chatText("proposal.routine.nextRun", { times }) : chatText("proposal.routine.nextRuns", { number: next.length, times });
          })()
        : chatText("proposal.routine.noRuns");
  const notes = [timing];
  if (delivery && delivery !== "chat") {
    notes.push(
      tr(panelStrings, sameChat ? "routines.form.sameChat" : "routines.form.newChat"),
      tr(panelStrings, `routines.form.deliveryMode.${delivery}`),
      tr(panelStrings, `routines.form.deliveryHint.${delivery}`),
    );
  } else if (sameChat) {
    notes.push(bot ? chatText("proposal.routine.sameBot", { bot: bot.name }) : chatText("proposal.routine.same"));
  } else {
    notes.push(bot ? chatText("proposal.routine.eachRunBot", { bot: bot.name }) : chatText("proposal.routine.eachRun"));
  }
  return {
    titles: { pending: chatText("proposal.routine.new", { name }), accepted: chatText("proposal.routine.scheduled", { name }), dismissed: chatText("proposal.routine.dismissed", { name }) },
    description: describeSchedule(schedule),
    text: prompt,
    warnings: [],
    notes,
    action: chatText("proposal.routine.create"),
  };
}

function changesView(proposal: Extract<Proposal, { kind: "changes" }>): ProposalView {
  const { summary, changes } = proposal.data;
  return {
    titles: { pending: chatText("proposal.changes.pending"), accepted: chatText("proposal.changes.applied"), dismissed: chatText("proposal.changes.dismissed") },
    description: summary,
    text: changes.map((change) => `- ${describeChange(change)}`).join("\n"),
    warnings: changeWarnings(changes),
    notes: [changes.length === 1 ? chatText("proposal.changes.applyOne") : chatText("proposal.changes.applyAll", { number: changes.length })],
    action: chatText("proposal.changes.apply"),
  };
}
