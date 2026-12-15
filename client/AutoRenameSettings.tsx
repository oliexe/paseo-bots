import { SettingsCard, SettingsInput, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import type { AutoRename } from "../shared/bot";
import { useBotHost, useProviders } from "./data";
import { useStrings } from "./i18n";
import { surfaceStrings } from "./i18n/surface";

export function AutoRenameSettings({ localHost, value, onChange }: { localHost: { id: string; label: string }; value: AutoRename; onChange(patch: Partial<AutoRename>): void }) {
  const t = useStrings(surfaceStrings);
  const providers = useProviders(useBotHost(null, localHost));
  const provider = providers.data?.find((entry) => entry.provider === value.provider);
  const models = (provider?.models ?? []).filter((model) => model.isSelectable !== false);
  return (
    <SettingsSection title={t("autoRename.title")} info={t("autoRename.info")}>
      <SettingsCard>
        <SettingsSelect
          label={t("autoRename.engine")}
          value={value.engine}
          options={[
            { label: t("autoRename.paseo"), value: "paseo" },
            { label: t("autoRename.cli"), value: "cli" },
          ]}
          onValueChange={(engine) => onChange({ engine })}
        />
        {value.engine === "paseo" ? (
          <>
            <SettingsSelect
              label={t("defaults.provider")}
              hint={value.provider ? undefined : t("autoRename.providerHint")}
              value={value.provider}
              options={[{ label: t("defaults.automatic"), value: "" }, ...(providers.data ?? []).map((entry) => ({ label: (entry.label ?? entry.provider) + (entry.status === "ready" ? "" : ` (${entry.status})`), value: entry.provider }))]}
              onValueChange={(provider) => onChange({ provider, model: null })}
            />
            {provider ? (
              <SettingsSelect
                label={t("defaults.model")}
                value={value.model ?? ""}
                options={[{ label: t("defaults.default"), value: "" }, ...models.map((entry) => ({ label: entry.label, value: entry.id }))]}
                onValueChange={(model) => onChange({ model: model || null })}
              />
            ) : null}
          </>
        ) : (
          <>
            <SettingsSelect
              label={t("autoRename.cliTool")}
              value={value.cli}
              options={[
                { label: "Claude Code", value: "claude" },
                { label: "Codex", value: "codex" },
                { label: "Gemini CLI", value: "gemini" },
              ]}
              onValueChange={(cli) => onChange({ cli, cliModel: "" })}
            />
            <SettingsInput
              key={value.cli}
              label={t("defaults.model")}
              hint={t("autoRename.cliModelHint")}
              initialValue={value.cliModel}
              // Only Claude Code has a stable alias for its light model; other CLIs' model IDs change too often to suggest.
              placeholder={value.cli === "claude" ? "haiku" : undefined}
              onChangeText={(cliModel) => onChange({ cliModel: cliModel.trim() })}
            />
          </>
        )}
      </SettingsCard>
    </SettingsSection>
  );
}
