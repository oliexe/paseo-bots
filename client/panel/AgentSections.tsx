import { useHosts, useRpc } from "@getpaseo/plugin/client";
import { Modal, SettingsAction, SettingsCard, SettingsRow, SettingsSection, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { APPS_MCP_NAME } from "../../shared/apps";
import { botMcpServers, defaultModel, toolGrants } from "../../shared/bot";
import { TOOLS_MCP_NAME } from "../../shared/bot-tools";
import { commandListRpc, commandRemoveRpc } from "../../shared/rpc";
import { useAgentProfiles, useBotHost, useHostWorkspaces, usePaseoTools, useProviderControls, useProviders } from "../data";
import { errorText } from "../native";
import type { PanelProps } from "./BotPanel";
import { AdvancedToggle, CardNote, DrillRow, InputField, SectionMeta, StatusBadge, Switch, TextAreaField } from "./controls";
import type { ProviderOptionControl } from "../chat/composer/controls-logic";
import { SelectRow } from "../ui/Select";
import { AppsPicker } from "./AppsPicker";
import { LibraryPicker } from "./LibraryPicker";
import { useStrings } from "../i18n";
import { panelStrings } from "../i18n/panel";

const MANAGED = "__managed__";
const ABSOLUTE_PATH = /^(\/|~(\/|$)|[A-Za-z]:[\\/]|\\\\)/;

// ---------------------------------------------------------------- access

export function AccessSection(props: PanelProps) {
  const { colors, bot, localHost, onPatch } = props;
  // A folder or grants already set count as in use, so they show.
  const [advanced, setAdvanced] = useState(bot.cwd !== null || bot.alwaysAllow.length > 0);
  const t = useStrings(panelStrings);
  return (
    <>
      <PaseoToolsSection colors={colors} bot={bot} localHost={localHost} />
      <LibraryPicker {...props} kind="mcp" title={t("access.mcpTitle")} info={t("access.mcpInfo")} />
      <AppsPicker colors={colors} bot={bot} localHost={localHost} onPatch={onPatch} />
      <AdvancedToggle colors={colors} open={advanced} onToggle={() => setAdvanced(!advanced)} />
      {advanced ? (
        <>
          <FolderSection {...props} />
          <GrantsSection {...props} />
        </>
      ) : null}
    </>
  );
}

function FolderSection({ colors, bot, localHost, onPatch }: PanelProps) {
  const host = useBotHost(bot.hostId, localHost);
  const workspaces = useHostWorkspaces(host);
  const [pathText, setPathText] = useState(bot.cwd ?? "");
  // Picking a folder from the list rewrites the path field; remounting resets its text.
  const [pathKey, setPathKey] = useState(0);
  const t = useStrings(panelStrings);
  // Shown by a select whose value isn't one of its options (SettingsSelect displays the raw value).
  const custom = t("access.folder.custom");
  const options = [
    ...(host.isLocal ? [{ label: t("access.folder.shared"), value: MANAGED }] : []),
    ...(workspaces.data ?? []).map((workspace) => ({ label: workspace.label, value: workspace.directory })),
  ];
  const folderValue = bot.cwd === null ? (host.isLocal ? MANAGED : t("access.folder.choose")) : options.some((option) => option.value === bot.cwd) ? bot.cwd : custom;
  const pathError = pathText.trim() && !ABSOLUTE_PATH.test(pathText.trim()) ? t("access.folder.absolutePath") : null;
  return (
    <SettingsSection title={t("access.folder.title")} info={t("access.folder.info")}>
      <SettingsCard>
        <SelectRow
          colors={colors}
          label={t("access.folder.label")}
          value={folderValue}
          options={options}
          onValueChange={(next) => {
            const cwd = next === MANAGED ? null : next;
            onPatch({ cwd });
            setPathText(cwd ?? "");
            setPathKey((key) => key + 1);
          }}
        />
        <InputField
          colors={colors}
          key={pathKey}
          label={t("access.folder.path")}
          hint={host.isLocal ? t("access.folder.pathHintLocal") : t("access.folder.pathHintRemote")}
          error={pathError}
          initialValue={pathText}
          placeholder={host.isLocal ? t("access.folder.pathPlaceholderLocal") : "/Users/me/work"}
          onChangeText={(text) => {
            setPathText(text);
            const trimmed = text.trim();
            if (!trimmed) onPatch({ cwd: null });
            else if (ABSOLUTE_PATH.test(trimmed)) onPatch({ cwd: trimmed });
          }}
        />
      </SettingsCard>
    </SettingsSection>
  );
}

function GrantsSection({ colors, bot, library, localHost, onPatch }: PanelProps) {
  const host = useBotHost(bot.hostId, localHost);
  const [allowText, setAllowText] = useState(bot.alwaysAllow.join("\n"));
  const lines = allowText.split("\n").map((line) => line.trim()).filter(Boolean);
  const servers = botMcpServers(bot, library);
  const oauthNeedsProviderApproval = bot.provider !== "claude" && servers.some((server) => server.config.type !== "stdio" && server.config.oauth);
  // Only grants for the bot's own servers are sent; Paseo rejects the rest.
  const active = new Set([...servers.map((server) => server.name), ...(host.isLocal && bot.apps.length ? [APPS_MCP_NAME] : []), ...(host.isLocal ? [TOOLS_MCP_NAME] : [])]);
  const grants = toolGrants(lines).filter((grant) => active.has(grant.server));
  const ignored = lines.length - grants.length;
  const t = useStrings(panelStrings);
  return (
    <SettingsSection
      title={t("access.grants.title")}
      info={t("access.grants.info")}
      trailing={<SectionMeta colors={colors} text={ignored ? t("access.grants.validIgnored", { count: grants.length, ignored }) : t("access.grants.valid", { count: grants.length })} tone={ignored ? "warning" : undefined} />}
    >
      <SettingsCard>
        {oauthNeedsProviderApproval ? <SettingsRow label={t("access.grants.oauthLabel")} hint={t("access.grants.oauthHint")} /> : null}
        <TextAreaField
          colors={colors}
          monospace
          accessibilityLabel={t("access.grants.field")}
          value={allowText}
          onChangeText={(text) => {
            setAllowText(text);
            onPatch({ alwaysAllow: text.split("\n").map((line) => line.trim()).filter(Boolean) });
          }}
          autoCapitalize="none"
          autoCorrect={false}
          minHeight={72}
          placeholder={"gmail/search_threads\nfetch/fetch"}
        />
      </SettingsCard>
    </SettingsSection>
  );
}

/**
 * Paseo adds its own tools (other agents, workspaces, terminals, schedules, the
 * browser) to every agent it starts, bots included. Whether it does is a host
 * setting, so this shows it and can turn it back on.
 */
function PaseoToolsSection({ colors, bot, localHost }: Pick<PanelProps, "colors" | "bot" | "localHost">) {
  const host = useBotHost(bot.hostId, localHost);
  const tools = usePaseoTools(host, bot.provider);
  const [busy, setBusy] = useState(false);
  const state = tools.state;
  const t = useStrings(panelStrings);
  const label = !state ? (tools.loading ? t("access.tools.checking") : t("access.tools.unreadable")) : state.on ? t("access.tools.included") : t("access.tools.turnedOff");
  const hint = !state
    ? null
    : state.on
      ? t("access.tools.includedHint")
      : state.reason === "provider"
        ? t("access.tools.offProvider", { provider: bot.provider, host: host.label })
        : state.reason === "host"
          ? t("access.tools.offHost", { host: host.label })
          : t("access.tools.offMcp", { host: host.label });
  return (
    <SettingsSection title={t("access.tools.title")} info={t("access.tools.info")}>
      <SettingsCard>
        {state && !state.on && state.reason !== "mcp" ? (
          <SettingsAction
            label={label}
            hint={hint ?? undefined}
            actionLabel={busy ? t("access.tools.turningOn") : t("access.tools.turnOn")}
            disabled={busy}
            onPress={() => {
              setBusy(true);
              void tools.turnOn().finally(() => setBusy(false));
            }}
          />
        ) : (
          <SettingsRow label={label} hint={hint ?? undefined}>
            {state?.on ? <StatusBadge colors={colors} label={t("common.on")} variant="success" /> : null}
          </SettingsRow>
        )}
      </SettingsCard>
    </SettingsSection>
  );
}

// ---------------------------------------------------------------- model

export function ModelSection({ colors, bot, localHost, onPatch }: PanelProps) {
  const host = useBotHost(bot.hostId, localHost);
  const hosts = useHosts();
  const providers = useProviders(host);
  const profiles = useAgentProfiles(host);
  const provider = providers.data?.find((entry) => entry.provider === bot.provider);
  const models = (provider?.models ?? []).filter((model) => model.isSelectable !== false);
  const model = models.find((entry) => entry.id === bot.model);
  // What "Default" starts with, so the picker can name it instead of a bare "Default".
  const fallback = defaultModel(models);
  const thinking = (model ?? fallback?.model)?.thinkingOptions ?? [];
  const profile = (profiles.data ?? []).find((entry) => entry.provider === bot.provider && (entry.model ?? null) === bot.model);
  // Fast mode, service tier and the like: whatever the provider offers for this model.
  const controls = useProviderControls(host, bot.provider, bot.model ?? fallback?.model.id ?? null, bot.cwd || "/", !!provider);
  const t = useStrings(panelStrings);
  const providerPlaceholder = providers.isLoading ? t("model.loading") : t("model.chooseProvider");
  // Another host counts as in use, so it shows.
  const [advanced, setAdvanced] = useState(bot.hostId !== null);

  return (
    <>
      <SettingsSection title={t("model.agentTitle")} info={t("model.agentInfo")}>
        <SettingsCard>
          <SelectRow
            colors={colors}
            label={t("model.provider")}
            value={bot.provider || providerPlaceholder}
            disabled={providers.isLoading}
            options={(providers.data ?? []).map((entry) => ({ label: (entry.label ?? entry.provider) + (entry.status === "ready" ? "" : ` (${entry.status})`), value: entry.provider }))}
            onValueChange={(value) => {
              const entry = providers.data?.find((candidate) => candidate.provider === value);
              onPatch({ provider: value, model: null, modeId: entry?.defaultModeId ?? null, thinkingOptionId: null, options: {} });
            }}
          />
          <SelectRow
            colors={colors}
            label={t("model.model")}
            hint={provider && !bot.model && fallback && !fallback.marked ? t("model.noMarkedDefault", { provider: provider.label ?? provider.provider }) : undefined}
            value={provider ? (bot.model ?? "") : t("common.chooseProviderFirst")}
            disabled={!provider}
            options={provider ? [{ label: fallback ? t("common.defaultModel", { model: fallback.model.label }) : t("common.default"), value: "" }, ...models.map((entry) => ({ label: entry.label, value: entry.id }))] : []}
            // Options depend on the model (not every model has Fast mode), like thinking does.
            onValueChange={(value) => onPatch({ model: value || null, thinkingOptionId: null, options: {} })}
          />
          {thinking.length > 0 ? (
            <SelectRow
              colors={colors}
              label={t("model.thinking")}
              value={bot.thinkingOptionId ?? ""}
              options={[{ label: t("common.default"), value: "" }, ...thinking.map((option) => ({ label: option.label, value: option.id }))]}
              onValueChange={(value) => onPatch({ thinkingOptionId: value || null })}
            />
          ) : null}
          {(controls.data?.controls ?? []).map((control) => (
            <OptionControlRow key={control.key} colors={colors} control={control} options={bot.options ?? {}} defaults={controls.data?.options ?? {}} onPatch={onPatch} />
          ))}
        </SettingsCard>
      </SettingsSection>
  
      <AdvancedToggle colors={colors} open={advanced} onToggle={() => setAdvanced(!advanced)} />
      {advanced ? (
        <SettingsSection title={t("model.whereTitle")} info={t("model.whereInfo")}>
          <SettingsCard>
            <SelectRow
              colors={colors}
              label={t("model.host")}
              hint={host.isLocal ? t("model.thisHost") : undefined}
              error={host.online ? null : t("model.hostOffline", { host: host.label })}
              value={bot.hostId ?? ""}
              options={[
                { label: localHost.label, value: "" },
                ...hosts
                  .filter((entry) => entry.serverId !== localHost.id)
                  .map((entry) => ({ label: `${entry.label}${entry.status === "online" ? "" : ` (${entry.status})`}`, value: entry.serverId })),
              ]}
              onValueChange={(value) => onPatch({ hostId: value || null, provider: "", model: null, modeId: null, thinkingOptionId: null, options: {}, cwd: value ? bot.cwd : null })}
            />
            {(profiles.data ?? []).length > 0 ? (
              <SelectRow
                colors={colors}
                label={t("model.profile")}
                hint={t("model.profileHint")}
                value={profile?.id ?? t("model.custom")}
                options={profiles.data!.map((entry) => ({ label: entry.name, value: entry.id }))}
                onValueChange={(id) => {
                  const chosen = profiles.data?.find((entry) => entry.id === id);
                  if (chosen) onPatch({ provider: chosen.provider, model: chosen.model ?? null, modeId: chosen.modeId ?? null, thinkingOptionId: chosen.thinkingOptionId ?? null, options: chosen.options ?? {} });
                }}
              />
            ) : null}
          </SettingsCard>
        </SettingsSection>
      ) : null}
    </>
  );
}

/** One provider option; picking the provider's own default drops the key so it follows the provider. */
function OptionControlRow({ colors, control, options, defaults, onPatch }: Pick<PanelProps, "colors" | "onPatch"> & { control: ProviderOptionControl; options: Record<string, unknown>; defaults: Record<string, unknown> }) {
  const t = useStrings(panelStrings);
  const set = (value: unknown) => {
    const { [control.key]: _dropped, ...rest } = options;
    onPatch({ options: value === undefined ? rest : { ...rest, [control.key]: value } });
  };
  if (control.type === "toggle") {
    const fallback = typeof defaults[control.key] === "boolean" ? (defaults[control.key] as boolean) : (control.defaultValue ?? false);
    const value = typeof options[control.key] === "boolean" ? (options[control.key] as boolean) : fallback;
    return (
      <SettingsRow label={control.label} hint={control.description}>
        <Switch colors={colors} label={control.label} value={value} onValueChange={(on) => set(on === fallback ? undefined : on)} />
      </SettingsRow>
    );
  }
  const value = typeof options[control.key] === "string" ? (options[control.key] as string) : "";
  return (
    <SelectRow
      colors={colors}
      label={control.label}
      hint={control.description}
      value={value}
      options={[{ label: t("common.default"), value: "" }, ...control.choices.map((choice) => ({ label: choice.label, value: choice.value }))]}
      onValueChange={(next) => set(next || undefined)}
    />
  );
}

// ---------------------------------------------------------------- permissions

export function PermissionsSection({ colors, bot, localHost, onPatch }: PanelProps) {
  const host = useBotHost(bot.hostId, localHost);
  const providers = useProviders(host);
  const provider = providers.data?.find((entry) => entry.provider === bot.provider);
  const modes = provider?.modes ?? [];
  const current = modes.find((mode) => mode.id === (bot.modeId ?? provider?.defaultModeId));
  const t = useStrings(panelStrings);
  return (
    <>
      <SettingsSection title={t("permissions.approvalTitle")} info={t("permissions.approvalInfo")}>
        <SettingsCard>
          <SelectRow
            colors={colors}
            label={t("permissions.mode")}
            hint={provider ? (current?.description ? `${current.label}: ${current.description}` : undefined) : t("permissions.pickProvider")}
            value={provider ? (bot.modeId ?? "") : t("common.chooseProviderFirst")}
            disabled={!provider}
            options={provider ? [{ label: t("common.default"), value: "" }, ...modes.map((mode) => ({ label: mode.label, value: mode.id }))] : []}
            onValueChange={(value) => onPatch({ modeId: value || null })}
          />
        </SettingsCard>
      </SettingsSection>
      {host.isLocal ? (
        <SettingsSection title={t("permissions.otherBotsTitle")} info={t("permissions.otherBotsInfo")}>
          <SettingsCard>
            <SelectRow
              colors={colors}
              label={t("permissions.contactBots")}
              hint={bot.contactBots === "ask" ? t("permissions.contactAskHint") : bot.contactBots === "allow" ? t("permissions.contactAllowHint") : t("permissions.contactOffHint")}
              value={bot.contactBots}
              options={[
                { label: t("permissions.askFirst"), value: "ask" },
                { label: t("permissions.allowed"), value: "allow" },
                { label: t("common.off"), value: "off" },
              ]}
              onValueChange={(contactBots) => onPatch({ contactBots })}
            />
          </SettingsCard>
        </SettingsSection>
      ) : null}
      {host.isLocal ? <AllowedCommands colors={colors} bot={bot} /> : null}
    </>
  );
}

/** OpenMausBot's saved commands: each is one exact command in one folder, added from its approval card. */
function AllowedCommands({ colors, bot }: Pick<PanelProps, "colors" | "bot">) {
  const list = useRpc(commandListRpc);
  const remove = useRpc(commandRemoveRpc);
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const key = ["paseo-bots", "commands", bot.id];
  const rules = useQuery({ queryKey: key, queryFn: () => list({ botId: bot.id }) });
  const items = rules.data?.rules ?? [];
  const t = useStrings(panelStrings);
  return (
    <SettingsSection title={t("permissions.commandsTitle")} info={t("permissions.commandsInfo")}>
      <SettingsCard>
        <DrillRow colors={colors} label={t("permissions.allowedCommands")} hint={rules.isLoading ? t("common.loading") : items.length ? t("permissions.commandCount", { count: items.length }) : t("common.noneYet")} onPress={() => setOpen(true)} />
      </SettingsCard>
      {open ? (
        <Modal title={t("permissions.allowedCommands")} open onOpenChange={(next) => !next && setOpen(false)}>
          <Modal.Content>
            <SettingsCard>
              {items.length === 0 ? <CardNote colors={colors} text={t("permissions.commandsEmpty")} /> : null}
              {items.map((rule) => (
                <SettingsAction
                  key={rule.id}
                  label={rule.command}
                  hint={rule.cwd}
                  actionLabel={t("common.remove")}
                  onPress={() =>
                    void remove({ botId: bot.id, id: rule.id })
                      .then(() => queryClient.invalidateQueries({ queryKey: key }))
                      .catch((error: unknown) => toast.error(errorText(error)))
                  }
                />
              ))}
            </SettingsCard>
          </Modal.Content>
        </Modal>
      ) : null}
    </SettingsSection>
  );
}
