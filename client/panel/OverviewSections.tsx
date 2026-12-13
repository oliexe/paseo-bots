import { useRpc } from "@getpaseo/plugin/client";
import { Modal, SettingsAction, SettingsCard, SettingsRow, SettingsSection } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { botLimits, botMcpServers, botSkills, estimateTokens, utf8Bytes, type Bot } from "../../shared/bot";
import { teamOf } from "../../shared/groups";
import { describeSchedule } from "../../shared/routines";
import { systemPromptRpc } from "../../shared/rpc";
import { relativeTime } from "../../shared/time";
import { useBotChats, useBotHost } from "../data";
import { MONO_FONT, MONO_PROPS } from "../native";
import { code, codeLine, ui } from "../typography";
import { useAppsCatalog, useAppsStatus } from "../library/apps";
import type { PanelProps } from "./BotPanel";
import { CardNote, DrillRow, SectionMeta } from "./controls";
import { tr, useStrings } from "../i18n";
import { panelStrings } from "../i18n/panel";

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

// ---------------------------------------------------------------- overview

function size(text: string): string {
  return tr(panelStrings, "overview.size", { size: (utf8Bytes(text) / 1000).toFixed(1), tokens: estimateTokens(text).toLocaleString() });
}

/** "Chief of Staff of Ops", "On Ops, led by Scout" or "No team". */
function teamLine(bot: Bot, groups: PanelProps["groups"]): string {
  const group = teamOf(bot.id, groups);
  if (!group) return tr(panelStrings, "overview.noTeam");
  if (group.leadId === bot.id) return tr(panelStrings, "overview.chiefOf", { team: group.name });
  return tr(panelStrings, "overview.onTeam", { team: group.name });
}

export function OverviewSection({ colors, bot, library, groups, localHost, onSetup }: PanelProps) {
  const host = useBotHost(bot.hostId, localHost);
  const compose = useRpc(systemPromptRpc);
  const promptBot = useDebounced(bot, 600);
  const prompt = useQuery({
    // The server reads skills and teams from the saved settings, so changes there recompose too.
    queryKey: ["paseo-bots", "prompt", JSON.stringify(promptBot), host.isLocal, JSON.stringify(library.skills), JSON.stringify(groups)],
    queryFn: () => compose({ bot: promptBot, local: host.isLocal }),
    // Keep the previous composition while edits recompose it, so the card doesn't jump.
    placeholderData: (previous) => previous,
  });
  const [sheet, setSheet] = useState<"summary" | "prompt" | null>(null);
  const t = useStrings(panelStrings);

  const appsStatus = useAppsStatus();
  const appNames = new Map((useAppsCatalog(appsStatus.data?.configured ?? false).data?.apps ?? []).map((app) => [app.slug, app.name]));
  const tools = [
    ...botMcpServers(bot, library).map((server) => server.name),
    ...botSkills(bot, library).map((skill) => t("overview.skillTag", { name: skill.id })),
    ...(appsStatus.data?.configured && host.isLocal ? bot.apps.map((slug) => t("overview.appTag", { name: appNames.get(slug) ?? slug })) : []),
  ];
  const sections = prompt.data?.sections ?? [];

  return (
    <>
      <SettingsSection title={t("overview.setupTitle")}>
        <SettingsCard>
          <SettingsAction label={t("overview.setUp")} hint={t("overview.setUpHint")} actionLabel={t("overview.start")} onPress={onSetup} />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("overview.aboutTitle")}>
        <SettingsCard>
          <DrillRow colors={colors} label={t("overview.summary")} hint={t("overview.summaryHint")} onPress={() => setSheet("summary")} />
          <DrillRow colors={colors} label={t("overview.systemPrompt")} hint={prompt.data ? size(prompt.data.systemPrompt) : prompt.isError ? t("overview.composeFailed") : t("common.loading")} onPress={() => setSheet("prompt")} />
        </SettingsCard>
      </SettingsSection>
      {sheet === "summary" ? (
        <Modal title={t("overview.summary")} open onOpenChange={(next) => !next && setSheet(null)}>
          <Modal.Content>
            <SettingsCard>
              <SettingsRow label={t("overview.does")} hint={bot.title || bot.description || t("overview.noTitle")} />
              <SettingsRow label={t("overview.team")} hint={teamLine(bot, groups)} />
              <SettingsRow label={t("overview.canReach")} hint={tools.length ? tools.join(t("history.separator")) : t("overview.builtInOnly")} />
              <SettingsRow label={t("overview.runs")} hint={bot.routines.length ? bot.routines.map((routine) => { const line = `${routine.name}: ${describeSchedule(routine.schedule)}`; return routine.enabled ? line : t("overview.paused", { line }); }).join("\n") : t("overview.onlyWhenMessaged")} />
              <SettingsRow label={t("overview.wont")} hint={botLimits(bot, { local: host.isLocal, appsConfigured: !!appsStatus.data?.configured }).join("\n")} />
            </SettingsCard>
          </Modal.Content>
        </Modal>
      ) : null}
      {sheet === "prompt" ? (
        <Modal title={t("overview.systemPrompt")} open onOpenChange={(next) => !next && setSheet(null)}>
          <Modal.Content>
            <Text style={{ fontSize: ui(14), color: colors.foregroundMuted }}>{prompt.data ? t("overview.sentWithSize", { size: size(prompt.data.systemPrompt) }) : t("overview.sentWith")}</Text>
            {sections.length === 0 ? <CardNote colors={colors} text={prompt.isError ? t("overview.composeFailed") : t("common.loading")} loading={!prompt.isError} /> : null}
            {sections.map((section) => (
              <View key={section.title} style={{ gap: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                  <Text style={{ fontSize: ui(14), color: colors.foreground }}>{section.title}</Text>
                  <SectionMeta colors={colors} text={size(section.text)} />
                </View>
                <View style={{ padding: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface1 }}>
                  <Text selectable {...MONO_PROPS} style={{ fontFamily: MONO_FONT, fontSize: code(), lineHeight: codeLine(), color: colors.foreground }}>
                    {section.text}
                  </Text>
                </View>
              </View>
            ))}
          </Modal.Content>
        </Modal>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------- history

function summarize(before: Bot, after: Bot): string {
  const fields = ["name", "title", "description", "avatar", "soul", "skillIds", "routines", "playbooks", "mcpServerIds", "apps", "alwaysAllow", "contactBots", "cwd", "hostId", "provider", "model", "modeId", "thinkingOptionId"] as const satisfies readonly (keyof Bot)[];
  const changed = fields.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key])).map((key) => tr(panelStrings, `history.fields.${key}`));
  return changed.length ? tr(panelStrings, "history.changedSince", { fields: changed.join(tr(panelStrings, "history.separator")) }) : tr(panelStrings, "history.same");
}

export function HistorySection({ colors, bot, history, onRestore }: PanelProps) {
  const mine = history.filter((entry) => entry.botId === bot.id).reverse();
  const t = useStrings(panelStrings);
  return (
    <SettingsSection title={t("history.title")} info={t("history.info")}>
      <SettingsCard>
        {mine.length === 0 ? <CardNote colors={colors} text={t("history.empty")} /> : null}
        {mine.map((entry) => (
          <SettingsAction key={entry.at} label={t("history.version", { when: relativeTime(entry.at) })} hint={summarize(entry.snapshot, bot)} actionLabel={t("history.restore")} onPress={() => onRestore(entry.snapshot)} />
        ))}
      </SettingsCard>
    </SettingsSection>
  );
}

// ---------------------------------------------------------------- usage

export function UsageSection({ bot, localHost }: PanelProps) {
  const host = useBotHost(bot.hostId, localHost);
  const chats = useBotChats(host, bot.id);
  const list = chats.data ?? [];
  const sum = (pick: (usage: NonNullable<(typeof list)[number]["lastUsage"]>) => number | undefined) =>
    list.reduce((total, chat) => total + (chat.lastUsage ? (pick(chat.lastUsage) ?? 0) : 0), 0);
  const input = sum((usage) => usage.inputTokens);
  const output = sum((usage) => usage.outputTokens);
  const cost = sum((usage) => usage.totalCostUsd);
  const working = list.filter((chat) => chat.status === "running").length;
  const loading = chats.isLoading;
  const t = useStrings(panelStrings);
  return (
    <SettingsSection title={t("usage.title")} info={t("usage.info")}>
      <SettingsCard>
        <SettingsRow label={t("usage.chats")} hint={loading ? t("common.loading") : working ? t("usage.openWorking", { count: list.length, working }) : t("usage.open", { count: list.length })} />
        <SettingsRow label={t("usage.tokens")} hint={loading ? t("common.loading") : t("usage.inOut", { input: input.toLocaleString(), output: output.toLocaleString() })} />
        <SettingsRow label={t("usage.cost")} hint={loading ? t("common.loading") : cost > 0 ? `$${cost.toFixed(2)}` : t("usage.notReported")} />
      </SettingsCard>
    </SettingsSection>
  );
}
