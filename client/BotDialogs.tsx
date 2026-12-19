import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { copyText, Icon, Modal, SettingsAction, SettingsCard, SettingsSection, SettingsSwitch, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { DEFAULT_AUTO_RENAME, type AutoRename, type Bot, type BotAvatar, type BotDefaults, type Preset } from "../shared/bot";
import { autoRenameModelLabel } from "../shared/chat";
import { exportBotRpc } from "../shared/rpc";
import { BOT_TEMPLATES, type BotTemplate } from "../shared/templates";
import { AutoRenameSettings } from "./AutoRenameSettings";
import { Avatar } from "./Avatar";
import { NewBotDefaults } from "./NewBotDefaults";
import { useBotHost, useProviders, type LocalHost } from "./data";
import { errorText, MONO_FONT, MONO_PROPS, nativeTokens, useHover } from "./native";
import { Button, FormTextArea, SectionLink, SheetActions } from "./panel/controls";
import type { MenuEntry } from "./ui/Menu";
import { code, codeLine, ui } from "./typography";
import { tr, useStrings } from "./i18n";
import { surfaceStrings } from "./i18n/surface";

type Colors = PluginTheme["colors"];

// ------------------------------------------------------------------ new bot

export function NewBotDialog({
  colors,
  presets,
  defaults,
  localHost,
  onDefaultsChange,
  onDeletePreset,
  onClose,
  onCreate,
  onImport,
}: {
  colors: Colors;
  presets: readonly Preset[];
  defaults: BotDefaults;
  localHost: LocalHost;
  onDefaultsChange(patch: Partial<BotDefaults>): void;
  onDeletePreset(preset: Preset): Promise<void>;
  onClose(): void;
  onCreate(start: { template?: BotTemplate; preset?: Preset } | undefined, defaults: BotDefaults): void;
  onImport(json: string): Promise<void>;
}) {
  const t = useStrings(surfaceStrings);
  const [json, setJson] = useState("");
  const [importing, setImporting] = useState(false);
  const [editingDefaults, setEditingDefaults] = useState(false);
  const [managingPresets, setManagingPresets] = useState(false);
  const [pendingPreset, setPendingPreset] = useState<string | null>(null);
  const [draftDefaults, setDraftDefaults] = useState(defaults);
  const defaultsRef = useRef(defaults);
  const toast = useToast();
  return (
    <Modal title={t("newBot.title")} open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content>
        <SettingsSection title={t("newBot.startFrom")}>
          <SettingsCard>
            <StartRow colors={colors} label={t("newBot.blank")} hint={t("newBot.blankHint")} onPress={() => onCreate(undefined, defaultsRef.current)} />
            {BOT_TEMPLATES.map((template) => (
              <StartRow key={template.id} colors={colors} label={template.title} hint={template.description} avatar={{ seed: template.avatarSeed }} onPress={() => onCreate({ template }, defaultsRef.current)} />
            ))}
          </SettingsCard>
        </SettingsSection>
        {presets.length ? (
          <SettingsSection title={t("newBot.presets")} info={t("newBot.presetsInfo")} trailing={<SectionLink colors={colors} label={managingPresets ? t("common.done") : t("newBot.manage")} icon={managingPresets ? "Check" : "Pencil"} onPress={() => setManagingPresets(!managingPresets)} />}>
            <SettingsCard>
              {presets.map((preset) => (
                managingPresets ? <SettingsAction key={preset.id} label={preset.name} hint={preset.title || preset.description} actionLabel={pendingPreset === preset.id ? t("newBot.deleting") : t("common.delete")} disabled={pendingPreset !== null} onPress={() => {
                  if (pendingPreset) return;
                  setPendingPreset(preset.id);
                  void onDeletePreset(preset).catch((error: unknown) => toast.error(errorText(error))).finally(() => setPendingPreset(null));
                }} /> : <StartRow key={preset.id} colors={colors} label={preset.name} hint={preset.title || preset.description} avatar={preset.avatar} onPress={() => onCreate({ preset }, defaultsRef.current)} />
              ))}
            </SettingsCard>
          </SettingsSection>
        ) : null}
        {editingDefaults ? <NewBotDefaults colors={colors} localHost={localHost} defaults={draftDefaults} trailing={<SectionLink colors={colors} label={t("common.done")} icon="Check" onPress={() => setEditingDefaults(false)} />} onChange={(patch) => {
          defaultsRef.current = { ...defaultsRef.current, ...patch };
          setDraftDefaults(defaultsRef.current);
          onDefaultsChange(patch);
        }} /> : <SettingsCard><SettingsAction label={t("newBot.defaults")} hint={t("newBot.defaultsHint")} actionLabel={t("newBot.configure")} onPress={() => setEditingDefaults(true)} /></SettingsCard>}
        <SettingsSection title={t("newBot.import")} info={t("newBot.importInfo")}>
          <FormTextArea
            colors={colors}
            monospace
            accessibilityLabel={t("newBot.importFile")}
            value={json}
            onChangeText={setJson}
            autoCapitalize="none"
            autoCorrect={false}
            minHeight={120}
            placeholder='{"format": "paseo-bots", …}'
          />
          <SheetActions>
            <Button
              colors={colors}
              variant="default"
              label={importing ? t("newBot.importing") : t("newBot.import")}
              loading={importing}
              disabled={!json.trim()}
              onPress={() => {
                setImporting(true);
                void onImport(json)
                  .catch((error: unknown) => toast.error(errorText(error)))
                  .finally(() => setImporting(false));
              }}
            />
          </SheetActions>
        </SettingsSection>
      </Modal.Content>
    </Modal>
  );
}

/** A whole-row pressable settings row (settings card geometry: 16 padding, 14/12 text). */
function StartRow({ colors, label, hint, avatar, onPress }: { colors: Colors; label: string; hint: string; avatar?: Partial<BotAvatar> & { seed: string }; onPress(): void }) {
  const t = useStrings(surfaceStrings);
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("newBot.create", { name: label })}
      accessibilityHint={hint}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 16,
        paddingHorizontal: 16,
        backgroundColor: pressed || hovered ? colors.surface2 : "transparent",
      })}
    >
      {avatar ? (
        <Avatar avatar={avatar} size={28} dark={nativeTokens(colors).dark} />
      ) : (
        <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface2 }}>
          <Icon name="Plus" size={14} color={colors.foregroundMuted} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: ui(14), color: colors.foreground }}>
          {label}
        </Text>
        {hint ? (
          <Text numberOfLines={2} style={{ marginTop: 4, fontSize: ui(12), color: colors.foregroundMuted }}>
            {hint}
          </Text>
        ) : null}
      </View>
      <Icon name="ChevronRight" size={14} color={hovered ? colors.foreground : colors.foregroundMuted} />
    </Pressable>
  );
}

// ------------------------------------------------------------------ rename

interface RenameAutoRenameConfig {
  value: AutoRename;
  localHost: LocalHost;
  bot: Pick<Bot, "provider" | "model">;
  onSave(value: AutoRename): Promise<boolean> | void;
}

interface RenameDialogProps {
  colors: Colors;
  title: string;
  initialValue: string;
  placeholder?: string;
  submitLabel?: string;
  maxLength?: number;
  /** Fills the input with a suggested name; receives a one-time override when the user changed the model without saving it as default. */
  onSuggest?: (override?: AutoRename) => Promise<string>;
  /** Shows the active summarization model and lets the user adjust it inline; only chat renames pass it. */
  autoRename?: RenameAutoRenameConfig;
  onClose(): void;
  onSubmit(value: string): Promise<void> | void;
}

/**
 * Paseo's AdaptiveRenameModal (components/rename-modal.tsx): the current name selected
 * in one input, the error inline, Cancel and Rename side by side. It stays open on errors.
 */
export function RenameDialog({ colors, title, initialValue, placeholder, submitLabel: submitOverride, maxLength, onSuggest, autoRename, onClose, onSubmit }: RenameDialogProps) {
  const t = useStrings(surfaceStrings);
  const submitLabel = submitOverride ?? t("common.rename");
  const [draft, setDraft] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [editingModel, setEditingModel] = useState(false);
  const [savingDefault, setSavingDefault] = useState(false);
  const [savedModel, setSavedModel] = useState<AutoRename>(autoRename?.value ?? DEFAULT_AUTO_RENAME);
  const [modelDraft, setModelDraft] = useState<AutoRename>(autoRename?.value ?? DEFAULT_AUTO_RENAME);
  const isOneTime = !!autoRename && JSON.stringify(modelDraft) !== JSON.stringify(savedModel);
  const invalid = !draft.trim();
  const submitDisabled = pending || suggesting || savingDefault || draft === initialValue || invalid;

  const saveDefaultModel = async () => {
    if (!autoRename || !isOneTime || savingDefault || pending || suggesting) return;
    setSavingDefault(true);
    try {
      const ok = await autoRename.onSave(modelDraft);
      if (ok !== false) {
        setSavedModel(modelDraft);
        setEditingModel(false);
      }
    } finally {
      setSavingDefault(false);
    }
  };

  const submit = async () => {
    if (pending || suggesting || savingDefault || draft === initialValue) return;
    if (invalid) {
      setError(t("rename.required"));
      return;
    }
    try {
      setPending(true);
      await onSubmit(draft.trim());
      setPending(false);
      onClose();
    } catch (err) {
      setPending(false);
      setError(err instanceof Error && err.message ? err.message : t("common.unableToSave"));
    }
  };
  const suggest = async () => {
    if (!onSuggest || suggesting || pending || savingDefault) return;
    setSuggesting(true);
    try {
      // Unsaved inline model edits apply to this summary only; global settings only change on "Save as default".
      const next = await onSuggest(isOneTime ? modelDraft : undefined);
      setDraft(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t("rename.suggestError"));
    } finally {
      setSuggesting(false);
    }
  };
  const cancel = () => {
    if (pending || savingDefault) return;
    onClose();
  };

  return (
    <Modal title={title} open onOpenChange={(open) => !open && cancel()}>
      <Modal.Content>
        <View style={{ gap: 12, paddingBottom: 8 }}>
          <TextInput
            accessibilityLabel={title}
            value={draft}
            onChangeText={(value) => {
              setDraft(value);
              setError(null);
            }}
            placeholder={placeholder}
            placeholderTextColor={colors.foregroundMuted}
            maxLength={maxLength}
            autoFocus
            selectTextOnFocus
            autoCapitalize="none"
            autoCorrect={false}
            editable={!pending && !suggesting}
            returnKeyType="done"
            onSubmitEditing={() => void submit()}
            style={{
              backgroundColor: colors.surface0,
              color: colors.foreground,
              paddingVertical: 12,
              paddingHorizontal: 12,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: colors.border,
              fontSize: ui(14),
            }}
          />
          {onSuggest ? (
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <Button colors={colors} variant="outline" icon="Sparkles" label={suggesting ? t("rename.suggesting") : t("rename.suggest")} loading={suggesting} disabled={pending || savingDefault} onPress={() => void suggest()} />
                {autoRename ? (
                  <AutoRenameModelChip
                    colors={colors}
                    localHost={autoRename.localHost}
                    bot={autoRename.bot}
                    value={modelDraft}
                    oneTime={isOneTime}
                    open={editingModel}
                    disabled={pending || suggesting || savingDefault}
                    onPress={() => setEditingModel((open) => !open)}
                  />
                ) : null}
              </View>
              {autoRename && editingModel ? (
                <View style={{ padding: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface1, gap: 10 }}>
                  <AutoRenameSettings
                    colors={colors}
                    localHost={autoRename.localHost}
                    value={modelDraft}
                    bot={autoRename.bot}
                    title={t("autoRename.summaryModel")}
                    trailing={
                      <Text style={{ fontSize: ui(12), color: isOneTime ? colors.accent : colors.foregroundMuted }}>
                        {isOneTime ? t("autoRename.scopeOnce") : t("autoRename.scopeDefault")}
                      </Text>
                    }
                    onChange={(patch) => setModelDraft((current) => ({ ...current, ...patch }))}
                  />
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
                    <Button
                      colors={colors}
                      size="xs"
                      variant="ghost"
                      label={t("autoRename.useOnce")}
                      disabled={savingDefault || pending || suggesting}
                      onPress={() => setEditingModel(false)}
                    />
                    <Button
                      colors={colors}
                      size="xs"
                      variant="secondary"
                      label={savingDefault ? t("autoRename.savingDefault") : t("autoRename.saveAsDefault")}
                      loading={savingDefault}
                      disabled={!isOneTime || pending || suggesting}
                      onPress={() => void saveDefaultModel()}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
          {error ? <Text accessibilityRole="alert" style={{ color: colors.statusDanger, fontSize: ui(14) }}>{error}</Text> : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, ...(editingModel ? { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 } : {}) }}>
            <DialogButton colors={colors} label={t("common.cancel")} disabled={pending || savingDefault} onPress={cancel} />
            <DialogButton colors={colors} label={pending ? t("rename.saving") : submitLabel} primary disabled={submitDisabled} onPress={() => void submit()} />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  );
}

/** Shows the active Auto-rename model next to Auto-summarize and toggles inline settings. */
function AutoRenameModelChip({
  colors,
  localHost,
  bot,
  value,
  oneTime,
  open,
  disabled,
  onPress,
}: {
  colors: Colors;
  localHost: LocalHost;
  bot: Pick<Bot, "provider" | "model">;
  value: AutoRename;
  oneTime: boolean;
  open: boolean;
  disabled?: boolean;
  onPress(): void;
}) {
  const t = useStrings(surfaceStrings);
  const providers = useProviders(useBotHost(null, localHost));
  const { hovered, hoverProps } = useHover();
  const tokens = nativeTokens(colors);
  const baseLabel = autoRenameModelLabel(value, providers.data, {
    bot,
    defaultLabel: t("defaults.default"),
    botModelLabel: t("autoRename.botModel"),
    formatBotModel: (model) => t("autoRename.botModelValue", { model }),
  });
  const label = oneTime ? t("autoRename.onceTag", { model: baseLabel }) : baseLabel;
  const tint = open || hovered || oneTime ? colors.foreground : colors.foregroundMuted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("autoRename.modelButton", { model: label })}
      accessibilityState={{ expanded: open, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        maxWidth: "100%",
        minHeight: 32,
        paddingHorizontal: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: open || oneTime ? colors.accent : tokens.borderAccent,
        backgroundColor: open || hovered || pressed ? colors.surface2 : "transparent",
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Icon name="SlidersHorizontal" size={12} color={tint} />
      <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: ui(12), color: tint }}>
        {label}
      </Text>
      <Icon name={open ? "ChevronUp" : "ChevronDown"} size={12} color={tint} />
    </Pressable>
  );
}

/** Paseo's Button size="sm": secondary (surface3) or default (accent). */
function DialogButton({ colors, label, primary, disabled, onPress }: { colors: Colors; label: string; primary?: boolean; disabled?: boolean; onPress(): void }) {
  const fill = primary ? colors.accent : nativeTokens(colors).surface3;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 32,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: fill,
        backgroundColor: fill,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
      })}
    >
      <Text style={{ fontSize: ui(14), color: primary ? colors.accentForeground : colors.foreground }}>{label}</Text>
    </Pressable>
  );
}

// ------------------------------------------------------------------ menus

export interface BotMenuActions {
  bot: Bot;
  /** Chat header view controls shown above the bot actions. */
  chatHeader?: {
    onViewInPaseo?(): void;
    onBackToBots?(): void;
    nativeChatToggle?: MenuEntry;
  };
  onOpenInPaseo?: () => void;
  onOpenSettings(): void;
  onTogglePin(): void;
  /** Whether the bot has a row in Paseo's own sidebar. */
  inSidebar: boolean;
  onToggleSidebar(): void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onRename(): void;
  onDuplicate(): Promise<void>;
  onExport(): void;
  onCopyId(): void;
  onSaveAsPreset(): void;
  onToggleArchive(): void;
  onDelete(): Promise<void>;
}

/** The bot menu, after Paseo's project menu (sidebar-workspace-list.tsx ProjectMenuItems). */
export function botMenuEntries(actions: BotMenuActions): MenuEntry[] {
  const { bot, chatHeader } = actions;
  const entries: MenuEntry[] = [];
  if (chatHeader?.onViewInPaseo) entries.push({ label: tr(surfaceStrings, "menus.viewInPaseoChat"), icon: "MessageSquare", onSelect: chatHeader.onViewInPaseo });
  if (chatHeader?.onBackToBots) entries.push({ label: tr(surfaceStrings, "menus.backToBotsChat"), icon: "ArrowLeft", onSelect: chatHeader.onBackToBots });
  if (chatHeader?.nativeChatToggle) entries.push(chatHeader.nativeChatToggle);
  const settings = { label: tr(surfaceStrings, "menus.openBotSettings"), icon: "Settings", onSelect: actions.onOpenSettings };
  if (!chatHeader) entries.push(settings);
  if (actions.onOpenInPaseo) {
    entries.push({
      label: tr(surfaceStrings, chatHeader ? "menus.openInPaseoTab" : "menus.openInPaseo"),
      icon: "ExternalLink",
      onSelect: actions.onOpenInPaseo,
    });
  }
  if (chatHeader) {
    if (entries.length > 0) entries.push({ kind: "separator" });
    entries.push(settings);
  }
  entries.push({ label: bot.pinned ? tr(surfaceStrings, "menus.unpin") : tr(surfaceStrings, "menus.pinToTop"), icon: bot.pinned ? "PinOff" : "Pin", onSelect: actions.onTogglePin });
  entries.push({ label: actions.inSidebar ? tr(surfaceStrings, "menus.removeFromSidebar") : tr(surfaceStrings, "menus.showInSidebar"), icon: actions.inSidebar ? "PanelLeftClose" : "PanelLeft", onSelect: actions.onToggleSidebar });
  if (actions.onMoveUp || actions.onMoveDown) {
    entries.push({ label: tr(surfaceStrings, "menus.moveUp"), icon: "ArrowUp", disabled: !actions.onMoveUp, onSelect: () => actions.onMoveUp?.() });
    entries.push({ label: tr(surfaceStrings, "menus.moveDown"), icon: "ArrowDown", disabled: !actions.onMoveDown, onSelect: () => actions.onMoveDown?.() });
  }
  entries.push(
    { label: tr(surfaceStrings, "menus.renameBot"), icon: "Pencil", onSelect: actions.onRename },
    { label: tr(surfaceStrings, "menus.duplicate"), icon: "CopyPlus", pendingLabel: tr(surfaceStrings, "menus.duplicating"), onSelect: actions.onDuplicate },
    { label: tr(surfaceStrings, "menus.saveAsPreset"), icon: "BookmarkPlus", onSelect: actions.onSaveAsPreset },
    { label: tr(surfaceStrings, "menus.export"), icon: "Share", onSelect: actions.onExport },
    { label: tr(surfaceStrings, "menus.copyBotId"), icon: "Copy", onSelect: actions.onCopyId },
    { kind: "separator" },
    { label: bot.archived ? tr(surfaceStrings, "menus.unarchiveBot") : tr(surfaceStrings, "menus.archiveBot"), icon: bot.archived ? "ArchiveRestore" : "Archive", onSelect: actions.onToggleArchive },
    { label: tr(surfaceStrings, "menus.deleteBot"), icon: "Trash2", destructive: true, pendingLabel: tr(surfaceStrings, "menus.deleting"), onSelect: actions.onDelete },
  );
  return entries;
}

export interface ChatMenuActions {
  pinned: boolean;
  onCopyPath(): void;
  onCopyId(): void;
  onCopyTranscript(): Promise<void>;
  onTogglePin(): void;
  /** Absent when the chat can't be renamed from here (another host's chat). */
  onRename?: () => void;
  /** Titles the chat from its messages and renames it; absent with onRename. */
  onAutoRename?: () => Promise<void>;
  /** Short model name shown on the right of Auto-rename so the user sees what will run. */
  autoRenameLabel?: string;
  /** Present in manual order; undefined at an edge. `null` hides the pair (pinned chats, activity order). */
  move: { up?: () => void; down?: () => void } | null;
  onOpenInPaseo?: () => void;
  onArchive(): void;
}

/** The chat menu, after Paseo's workspace menu (sidebar/sidebar-workspace-menu.tsx). */
export function chatMenuEntries(actions: ChatMenuActions): MenuEntry[] {
  const entries: MenuEntry[] = [
    { label: tr(surfaceStrings, "menus.copyPath"), icon: "Copy", onSelect: actions.onCopyPath },
    { label: tr(surfaceStrings, "menus.copyChatId"), icon: "Copy", onSelect: actions.onCopyId },
    { label: tr(surfaceStrings, "menus.copyTranscript"), icon: "FileText", pendingLabel: tr(surfaceStrings, "menus.copying"), onSelect: actions.onCopyTranscript },
    ...(actions.onRename ? [{ label: tr(surfaceStrings, "menus.rename"), icon: "Pencil", onSelect: actions.onRename }] : []),
    ...(actions.onAutoRename ? [{ label: tr(surfaceStrings, "menus.autoRename"), icon: "Sparkles", trailing: actions.autoRenameLabel, pendingLabel: tr(surfaceStrings, "menus.autoRenaming"), onSelect: actions.onAutoRename }] : []),
    { label: actions.pinned ? tr(surfaceStrings, "menus.unpin") : tr(surfaceStrings, "menus.pinToTop"), icon: actions.pinned ? "PinOff" : "Pin", onSelect: actions.onTogglePin },
  ];
  if (actions.move) {
    entries.push({ label: tr(surfaceStrings, "menus.moveUp"), icon: "ArrowUp", disabled: !actions.move.up, onSelect: () => actions.move?.up?.() });
    entries.push({ label: tr(surfaceStrings, "menus.moveDown"), icon: "ArrowDown", disabled: !actions.move.down, onSelect: () => actions.move?.down?.() });
  }
  if (actions.onOpenInPaseo) entries.push({ label: tr(surfaceStrings, "menus.openInPaseo"), icon: "ExternalLink", onSelect: actions.onOpenInPaseo });
  entries.push({ label: tr(surfaceStrings, "menus.archive"), icon: "Archive", onSelect: actions.onArchive });
  return entries;
}

// ------------------------------------------------------------------ export

export function ExportDialog({ colors, bot, onClose }: { colors: Colors; bot: Bot; onClose(): void }) {
  const t = useStrings(surfaceStrings);
  const exportBot = useRpc(exportBotRpc);
  const toast = useToast();
  const [includeMemory, setIncludeMemory] = useState(false);
  const [json, setJson] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setJson(null);
    exportBot({ bot, includeMemory })
      .then((result) => !cancelled && setJson(result.json))
      .catch((error: unknown) => toast.error(errorText(error)));
    return () => {
      cancelled = true;
    };
    // The bot is a snapshot for this dialog; rebuild only when the memory choice changes.
  }, [includeMemory]);
  return (
    <Modal title={t("export.title", { name: bot.name })} open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content>
        <SettingsCard>
          <SettingsSwitch
            label={t("export.includeMemory")}
            hint={t("export.includeMemoryHint")}
            value={includeMemory}
            onValueChange={setIncludeMemory}
          />
          <SettingsAction
            label={t("export.copyFile")}
            hint={json ? t("export.fileHint", { size: (json.length / 1000).toFixed(1) }) : t("export.building")}
            actionLabel={t("export.copy")}
            disabled={!json}
            onPress={() => void copyText(json!).then(() => toast.show(t("export.copied"), { variant: "success" }))}
          />
        </SettingsCard>
        <Text {...MONO_PROPS} selectable numberOfLines={16} style={{ fontFamily: MONO_FONT, fontSize: code(), lineHeight: codeLine(), color: colors.foregroundMuted }}>
          {json ?? ""}
        </Text>
      </Modal.Content>
    </Modal>
  );
}

// ------------------------------------------------------------------ auto-rename

export function AutoRenameDialog({ colors, localHost, initial, onSave, onClose }: { colors: Colors; localHost: LocalHost; initial: AutoRename; onSave(value: AutoRename): void; onClose(): void }) {
  const t = useStrings(surfaceStrings);
  const [draft, setDraft] = useState(initial);
  return (
    <Modal
      title={t("autoRename.title")}
      open
      onOpenChange={(open) => {
        if (open) return;
        // One settings write per visit instead of saving on every keystroke.
        if (JSON.stringify(draft) !== JSON.stringify(initial)) onSave(draft);
        onClose();
      }}
    >
      <Modal.Content>
        <AutoRenameSettings colors={colors} localHost={localHost} value={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} />
      </Modal.Content>
    </Modal>
  );
}
