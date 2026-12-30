import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsInput, SettingsRow, SettingsSection } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { DEFAULT_AUTO_RENAME, DEFAULT_BOT_LIST_UI, type AutoRename, type Bot } from "../shared/bot";
import { formatProviderModel } from "../shared/chat";
import { useBotHost, useProviders } from "./data";
import { useStrings } from "./i18n";
import { dashboardStrings } from "./i18n/dashboard";
import { surfaceStrings } from "./i18n/surface";
import { Switch } from "./panel/controls";
import { ui, useTypeScale } from "./typography";
import { SelectRow } from "./ui/Select";
import { useBotSettings } from "./useBotSettings";

type Colors = PluginTheme["colors"];

export function AutoRenameSettings({
  colors,
  localHost,
  value,
  onChange,
  bot,
  title,
  trailing,
}: {
  colors: Colors;
  localHost: { id: string; label: string };
  value: AutoRename;
  onChange(patch: Partial<AutoRename>): void;
  /** When opened for a specific chat, shows which bot model Automatic resolves to. */
  bot?: Pick<Bot, "provider" | "model">;
  /** Overrides the section title (e.g. "Summary model" inside Rename chat). */
  title?: string;
  trailing?: ReactNode;
}) {
  const t = useStrings(surfaceStrings);
  const providers = useProviders(useBotHost(null, localHost));
  const provider = providers.data?.find((entry) => entry.provider === value.provider);
  const models = (provider?.models ?? []).filter((model) => model.isSelectable !== false);
  const defaultModel = models.find((model) => model.isDefault) ?? models[0];
  const defaultModelLabel = defaultModel ? `${t("defaults.default")} (${defaultModel.label})` : t("defaults.default");
  const botModel = bot ? formatProviderModel(bot.provider, bot.model, providers.data) : null;
  const providerHint = value.provider
    ? undefined
    : botModel
      ? t("autoRename.providerHintBot", { model: botModel })
      : t("autoRename.providerHint");
  return (
    <SettingsSection title={title ?? t("autoRename.title")} info={t("autoRename.info")} trailing={trailing}>
      <SettingsCard>
        <SelectRow
          colors={colors}
          inModal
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
            <SelectRow
              colors={colors}
              inModal
              label={t("defaults.provider")}
              hint={providerHint}
              value={value.provider}
              options={[{ label: t("defaults.automatic"), value: "" }, ...(providers.data ?? []).map((entry) => ({ label: (entry.label ?? entry.provider) + (entry.status === "ready" ? "" : ` (${entry.status})`), value: entry.provider }))]}
              onValueChange={(provider) => onChange({ provider, model: null })}
            />
            {provider ? (
              <SelectRow
                colors={colors}
                inModal
                label={t("defaults.model")}
                value={value.model ?? ""}
                options={[{ label: defaultModelLabel, value: "" }, ...models.map((entry) => ({ label: entry.label, value: entry.id }))]}
                onValueChange={(model) => onChange({ model: model || null })}
              />
            ) : null}
          </>
        ) : (
          <>
            <SelectRow
              colors={colors}
              inModal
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

/** Plugin settings screen under Paseo's Settings > Plugins > Bots. */
export function BotsAutoRenameSettingsScreen({ theme, host }: PluginSurfaceProps) {
  useTypeScale();
  const { settings, commit } = useBotSettings();
  const t = useStrings(surfaceStrings);
  const td = useStrings(dashboardStrings);
  const localHost = { id: host.id, label: host.label };
  const persisted = (settings.status === "ready" ? settings.values.autoRename : undefined) ?? DEFAULT_AUTO_RENAME;
  const persistedShowDashboard = (settings.status === "ready" ? settings.values.ui?.showDashboard : undefined) ?? DEFAULT_BOT_LIST_UI.showDashboard;
  const [showDashboardDraft, setShowDashboardDraft] = useState<boolean | null>(null);
  const [draft, setDraft] = useState<AutoRename | null>(null);
  const draftRef = useRef<AutoRename | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commitPending = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const pending = draftRef.current;
    if (!pending) return;
    draftRef.current = null;
    void commit((values) => ({ ...values, autoRename: pending })).finally(() => {
      if (!draftRef.current) setDraft(null);
    });
  };

  useEffect(() => () => commitPending(), []);

  if (settings.status === "loading") {
    return (
      <View style={{ padding: 16 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: ui(14) }}>{t("surface.loadingBots")}</Text>
      </View>
    );
  }
  if (settings.status !== "ready") {
    return (
      <View style={{ padding: 16 }}>
        <Text style={{ color: theme.colors.statusDanger, fontSize: ui(14) }}>{t("surface.readError", { error: settings.error })}</Text>
      </View>
    );
  }

  const current = draft ?? persisted;
  const update = (patch: Partial<AutoRename>) => {
    const next = { ...current, ...patch };
    setDraft(next);
    draftRef.current = next;
    // Debounce typing in the CLI model field; commit select changes immediately.
    const textOnly = Object.keys(patch).length === 1 && "cliModel" in patch;
    if (timer.current) clearTimeout(timer.current);
    if (textOnly) timer.current = setTimeout(commitPending, 350);
    else commitPending();
  };

  const showDashboard = showDashboardDraft ?? persistedShowDashboard;
  const toggleDashboard = (next: boolean) => {
    setShowDashboardDraft(next);
    void commit((values) => ({ ...values, ui: { ...DEFAULT_BOT_LIST_UI, ...values.ui, showDashboard: next } })).finally(() => {
      setShowDashboardDraft(null);
    });
  };

  return (
    <View style={{ gap: 16 }}>
      <SettingsSection title={td("settings.title")}>
        <SettingsCard>
          <SettingsRow
            label={td("settings.showInSidebar")}
            hint={td("settings.showInSidebarHint")}
          >
            <Switch
              colors={theme.colors}
              label={td("settings.showInSidebar")}
              value={showDashboard}
              onValueChange={toggleDashboard}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <AutoRenameSettings colors={theme.colors} localHost={localHost} value={current} onChange={update} />
    </View>
  );
}
