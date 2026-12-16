import { SettingsCard, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { defaultModel, type BotDefaults } from "../shared/bot";
import { useBotHost, useProviders } from "./data";
import { useStrings } from "./i18n";
import { surfaceStrings } from "./i18n/surface";

export function NewBotDefaults({ localHost, defaults, onChange, trailing }: { localHost: { id: string; label: string }; defaults: BotDefaults; onChange(patch: Partial<BotDefaults>): void; trailing?: ReactNode }) {
  const t = useStrings(surfaceStrings);
  const providers = useProviders(useBotHost(null, localHost));
  const provider = providers.data?.find((entry) => entry.provider === defaults.provider);
  const models = (provider?.models ?? []).filter((model) => model.isSelectable !== false);
  const fallback = defaultModel(models);
  const thinking = (models.find((model) => model.id === defaults.model) ?? fallback?.model)?.thinkingOptions ?? [];
  return (
    <SettingsSection title={t("defaults.title")} trailing={trailing} info={t("defaults.info")}>
      <SettingsCard>
        <SettingsSelect
          label={t("defaults.provider")}
          hint={defaults.provider ? undefined : t("defaults.providerHint")}
          value={defaults.provider}
          options={[{ label: t("defaults.automatic"), value: "" }, ...(providers.data ?? []).map((entry) => ({ label: (entry.label ?? entry.provider) + (entry.status === "ready" ? "" : ` (${entry.status})`), value: entry.provider }))]}
          onValueChange={(value) => onChange({ provider: value, model: null, modeId: null, thinkingOptionId: null })}
        />
        {provider ? (
          <>
            <SettingsSelect
              label={t("defaults.model")}
              hint={!defaults.model && fallback && !fallback.marked ? t("defaults.noMarkedDefault", { provider: provider.label ?? provider.provider }) : undefined}
              value={defaults.model ?? ""}
              options={[{ label: fallback ? t("defaults.defaultModel", { model: fallback.model.label }) : t("defaults.default"), value: "" }, ...models.map((entry) => ({ label: entry.label, value: entry.id }))]}
              onValueChange={(value) => onChange({ model: value || null, thinkingOptionId: null })}
            />
            <SettingsSelect label={t("defaults.mode")} value={defaults.modeId ?? ""} options={[{ label: t("defaults.default"), value: "" }, ...(provider.modes ?? []).map((mode) => ({ label: mode.label, value: mode.id }))]} onValueChange={(value) => onChange({ modeId: value || null })} />
            {thinking.length ? <SettingsSelect label={t("defaults.thinking")} value={defaults.thinkingOptionId ?? ""} options={[{ label: t("defaults.default"), value: "" }, ...thinking.map((option) => ({ label: option.label, value: option.id }))]} onValueChange={(value) => onChange({ thinkingOptionId: value || null })} /> : null}
          </>
        ) : null}
        <SettingsSelect
          label={t("defaults.contactBots")}
          value={defaults.contactBots}
          options={[
            { label: t("defaults.askFirst"), value: "ask" },
            { label: t("defaults.allowed"), value: "allow" },
            { label: t("defaults.off"), value: "off" },
          ]}
          onValueChange={(contactBots) => onChange({ contactBots })}
        />
      </SettingsCard>
    </SettingsSection>
  );
}
