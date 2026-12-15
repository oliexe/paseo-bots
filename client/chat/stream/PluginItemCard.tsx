import { Markdown, SettingsAction, SettingsCard, SettingsRow, SettingsSection } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import { useStrings } from "../../i18n";
import { chatStrings } from "../../i18n/chat";
import type { PluginItemCard as Card, PluginItemDecision } from "./plugin-items";

const BRIEF_KINDS = {
  decision: "pluginItem.kinds.decision",
  action: "pluginItem.kinds.action",
  review: "pluginItem.kinds.review",
  reviewers: "pluginItem.kinds.review",
  permission: "pluginItem.kinds.permission",
  paused: "pluginItem.kinds.paused",
  error: "pluginItem.kinds.error",
  done: "pluginItem.kinds.done",
} as const;

function optionsHint(decision: PluginItemDecision, recommended: string, chosen: string): string {
  const lines = decision.options.map((option) => {
    const marks = [option.chosen ? chosen : null, option.recommended ? recommended : null].filter(Boolean);
    return `${option.letter ? `${option.letter}. ` : ""}${option.label}${marks.length ? ` (${marks.join(", ")})` : ""}`;
  });
  if (decision.words) lines.push(decision.words);
  return lines.join("\n");
}

/**
 * Another plugin's timeline card, read-only. Its buttons need the owning plugin's renderer,
 * which only Paseo's own chat view can mount, so the card points there to answer it.
 */
export function PluginItemCard({ card, onOpenInPaseo }: { card: Card; onOpenInPaseo?(): void }) {
  const t = useStrings(chatStrings);
  const brief = card.itemKind === "brief" && card.pluginId === "follow-up";
  const kind = card.briefKind && card.briefKind in BRIEF_KINDS ? t(BRIEF_KINDS[card.briefKind as keyof typeof BRIEF_KINDS]) : null;
  const title = brief ? (kind ? t("pluginItem.needsYouKind", { kind }) : t("pluginItem.needsYou")) : t("pluginItem.fromPlugin", { plugin: card.pluginId });
  const open = card.state === null || card.state === "open";
  return (
    <SettingsSection title={title}>
      <SettingsCard>
        <View style={{ padding: 16 }}>
          <Markdown>{card.title}</Markdown>
          {card.detail ? <View style={{ marginTop: 8 }}><Markdown>{card.detail}</Markdown></View> : null}
        </View>
        {card.decisions.map((decision, index) => (
          <SettingsRow key={`${index}:${decision.question}`} label={decision.question} hint={optionsHint(decision, t("pluginItem.recommended"), t("pluginItem.chosen")) || undefined} />
        ))}
        {card.outcome ? <SettingsRow label={t("pluginItem.outcome")} hint={card.outcome} /> : null}
        {onOpenInPaseo ? (
          <SettingsAction label={open ? t("pluginItem.answerInPaseo") : t("pluginItem.seeInPaseo")} actionLabel={t("pluginItem.openInPaseo")} onPress={onOpenInPaseo} />
        ) : open ? (
          <SettingsRow label={t("pluginItem.readOnly")} hint={t("pluginItem.readOnlyHint")} />
        ) : null}
      </SettingsCard>
    </SettingsSection>
  );
}
