import { useRpc } from "@getpaseo/plugin/client";
import { copyText, Modal, SettingsAction, SettingsCard, SettingsRow, SettingsSection, SettingsSwitch, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { newPlaybookId, SOUL_MAX_BYTES, utf8Bytes, type Playbook } from "../../shared/bot";
import { parseTriggers } from "../../shared/playbooks";
import { memoryDeleteRpc, memoryListRpc, memoryReadRpc, memoryWriteRpc } from "../../shared/rpc";
import { useBotHost } from "../data";
import { confirmDialog, errorText } from "../native";
import type { PanelProps } from "./BotPanel";
import { LibraryPicker } from "./LibraryPicker";
import { Alert, Button, CardNote, DrillRow, FormTextArea, InputField, SectionLink, SectionMeta, SheetActions, TextAreaField } from "./controls";
import { ChangesSheet, LogSheet, useDailyLog, useMemoryJournal } from "./MemoryActivity";
import { useStrings } from "../i18n";
import { panelStrings } from "../i18n/panel";

type Colors = PanelProps["colors"];

const kb = (bytes: number) => (bytes / 1000).toFixed(1);


function LocalOnly({ colors, what }: { colors: Colors; what: "skills" | "memory" }) {
  const t = useStrings(panelStrings);
  return (
    <View style={{ marginBottom: 24 }}>
      <Alert colors={colors} description={what === "skills" ? t("knowledge.localOnlySkills") : t("knowledge.localOnlyMemory")} />
    </View>
  );
}

// ---------------------------------------------------------------- soul

/** Paseo's "Append system prompt": a row with Edit that opens a sheet with the text, Reset and Save. */
export function SoulSection({ colors, bot, onPatch }: PanelProps) {
  const [editing, setEditing] = useState(false);
  const bytes = utf8Bytes(bot.soul);
  const t = useStrings(panelStrings);
  return (
    <>
      <SettingsSection title={t("knowledge.soul.title")} info={t("knowledge.soul.info")}>
        <SettingsCard>
          <SettingsAction label={t("knowledge.soul.standing")} hint={t("knowledge.soul.standingHint")} actionLabel={t("common.edit")} onPress={() => setEditing(true)} />
          <SettingsRow
            label={t("knowledge.soul.size")}
            hint={bytes ? t("knowledge.soul.sizeHint", { size: kb(bytes), max: SOUL_MAX_BYTES / 1000 }) : t("knowledge.soul.empty")}
            error={bytes > SOUL_MAX_BYTES ? t("knowledge.soul.over", { max: SOUL_MAX_BYTES / 1000 }) : null}
          />
        </SettingsCard>
      </SettingsSection>
      {editing ? (
        <SoulSheet
          colors={colors}
          saved={bot.soul}
          onClose={() => setEditing(false)}
          onSave={(soul) => {
            onPatch({ soul });
            setEditing(false);
          }}
        />
      ) : null}
    </>
  );
}

function SoulSheet({ colors, saved, onClose, onSave }: { colors: Colors; saved: string; onClose(): void; onSave(soul: string): void }) {
  const [draft, setDraft] = useState(saved);
  const bytes = utf8Bytes(draft);
  const changed = draft !== saved;
  const t = useStrings(panelStrings);
  return (
    <Modal title={t("knowledge.soul.standing")} open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content>
        <FormTextArea
          colors={colors}
          accessibilityLabel={t("knowledge.soul.standing")}
          value={draft}
          onChangeText={setDraft}
          minHeight={320}
          placeholder={t("knowledge.soul.placeholder")}
        />
        <SheetActions
          leading={
            <SectionMeta colors={colors} text={`${kb(bytes)} / ${SOUL_MAX_BYTES / 1000} KB`} tone={bytes > SOUL_MAX_BYTES ? "danger" : bytes > SOUL_MAX_BYTES * 0.8 ? "warning" : undefined} />
          }
        >
          <Button colors={colors} variant="ghost" label={t("common.reset")} disabled={!changed} onPress={() => setDraft(saved)} />
          <Button colors={colors} variant="default" label={t("common.save")} disabled={!changed || bytes > SOUL_MAX_BYTES} onPress={() => onSave(draft)} />
        </SheetActions>
      </Modal.Content>
    </Modal>
  );
}

// ---------------------------------------------------------------- skills

export function SkillsSection(props: PanelProps) {
  const host = useBotHost(props.bot.hostId, props.localHost);
  const t = useStrings(panelStrings);
  return (
    <>
      {!host.isLocal ? <LocalOnly colors={props.colors} what="skills" /> : null}
      <LibraryPicker {...props} kind="skill" title={t("knowledge.skills.title")} info={t("knowledge.skills.info")} />
    </>
  );
}

// ---------------------------------------------------------------- memory

const TOPIC_NAME = /^[A-Za-z0-9 ._-]+$/;
const MEMORY_LINES = 200;
const MEMORY_BYTES = 24_000;

export function MemorySection({ colors, bot, localHost, onPatch }: PanelProps) {
  const host = useBotHost(bot.hostId, localHost);
  const list = useRpc(memoryListRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"topic" | "changes" | "log" | null>(null);
  const files = useQuery({ queryKey: ["paseo-bots", "memory", bot.id], queryFn: () => list({ botId: bot.id }), refetchInterval: 20_000 });
  const journal = useMemoryJournal(bot.id);
  const log = useDailyLog(bot.id);
  const refresh = () =>
    Promise.all([queryClient.invalidateQueries({ queryKey: ["paseo-bots", "memory", bot.id] }), queryClient.invalidateQueries({ queryKey: ["paseo-bots", "memory-journal", bot.id] })]);

  const data = files.data;
  const mainMemory = data?.files.find((file) => !file.topic);
  // With memory off nothing is loaded, so neither the budget nor its overflow applies.
  const over = bot.memory && !!mainMemory && (mainMemory.lines > MEMORY_LINES || mainMemory.bytes > MEMORY_BYTES);
  const changes = journal.data?.entries.length ?? 0;
  const days = log.data?.days.length ?? 0;
  const t = useStrings(panelStrings);

  return (
    <>
      {!host.isLocal ? <LocalOnly colors={colors} what="memory" /> : null}
      {files.error ? <Alert colors={colors} variant="error" title={t("knowledge.memory.loadError")} description={errorText(files.error)} actionLabel={t("common.retry")} onAction={() => void files.refetch()} /> : null}
      <SettingsSection title={t("knowledge.memory.promptTitle")} info={t("knowledge.memory.promptInfo")}>
        <SettingsCard>
          <SettingsSwitch label={t("knowledge.memory.load")} hint={t("knowledge.memory.loadHint")} value={bot.memory} onValueChange={(memory) => onPatch({ memory })} />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection
        title={t("knowledge.memory.filesTitle")}
        info={t("knowledge.memory.filesInfo")}
        trailing={<SectionLink colors={colors} label={t("knowledge.memory.newTopic")} onPress={() => setSheet("topic")} />}
      >
        <SettingsCard>
          {(data?.files ?? [{ name: "MEMORY.md", bytes: 0, lines: 0, topic: false }]).map((file) => (
            <DrillRow
              key={file.name}
              colors={colors}
              label={file.topic ? `memory/${file.name}` : file.name}
              hint={
                !data
                  ? t("common.loading")
                  : file.topic
                    ? t("knowledge.memory.topicHint", { lines: file.lines, size: kb(file.bytes) })
                    : bot.memory
                      ? t("knowledge.memory.loadedHint", { lines: data.injectedLines, maxLines: MEMORY_LINES, size: kb(data.injectedBytes), maxSize: MEMORY_BYTES / 1000 })
                      : t("knowledge.memory.unloadedHint", { lines: file.lines, size: kb(file.bytes) })
              }
              error={!file.topic && over ? t("knowledge.memory.overBudget") : null}
              hintLines={2}
              onPress={() => setOpen(file.name)}
            />
          ))}
          {data ? (
            <SettingsAction
              label={t("knowledge.memory.folder")}
              hint={data.folder.replace(/^\/(?:Users|home)\/[^/]+/, "~")}
              actionLabel={t("common.copy")}
              onPress={() => void copyText(data.folder).then(() => toast.show(t("knowledge.memory.pathCopied"), { variant: "success" }))}
            />
          ) : null}
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("common.activity")}>
        <SettingsCard>
          <DrillRow colors={colors} label={t("knowledge.memory.changes")} hint={journal.isLoading ? t("common.loading") : changes ? t("knowledge.memory.changeCount", { count: changes }) : t("knowledge.memory.noChanges")} onPress={() => setSheet("changes")} />
          <DrillRow colors={colors} label={t("knowledge.memory.dailyLog")} hint={log.isLoading ? t("common.loading") : days ? t("knowledge.memory.dayCount", { count: days }) : t("knowledge.memory.noEntries")} onPress={() => setSheet("log")} />
        </SettingsCard>
      </SettingsSection>
      {sheet === "topic" ? (
        <TopicSheet
          colors={colors}
          botId={bot.id}
          onClose={() => setSheet(null)}
          onCreated={(name) => {
            setSheet(null);
            setOpen(name);
            void refresh();
          }}
        />
      ) : null}
      {sheet === "changes" ? <ChangesSheet colors={colors} bot={bot} onUndone={() => void refresh()} onClose={() => setSheet(null)} /> : null}
      {sheet === "log" ? <LogSheet colors={colors} bot={bot} onClose={() => setSheet(null)} /> : null}
      {open ? <MemorySheet colors={colors} botId={bot.id} name={open} onChanged={() => void refresh()} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** A new topic file: its name, then it opens to write in. */
function TopicSheet({ colors, botId, onClose, onCreated }: { colors: Colors; botId: string; onClose(): void; onCreated(name: string): void }) {
  const write = useRpc(memoryWriteRpc);
  const toast = useToast();
  const [topic, setTopic] = useState("");
  const name = topic.trim().replace(/\.md$/, "");
  const [creating, setCreating] = useState(false);
  const createLock = useRef(false);
  const t = useStrings(panelStrings);
  const error = name && (!TOPIC_NAME.test(name) || name.length > 252) ? t("knowledge.memory.topicNameError") : null;
  const create = () => {
    if (createLock.current) return;
    createLock.current = true; setCreating(true);
    void write({ botId, name: `${name}.md`, text: `# ${name}\n`, expectedRevision: null })
      .then(() => onCreated(`${name}.md`))
      .catch((caught: unknown) => toast.error(errorText(caught)))
      .finally(() => { createLock.current = false; setCreating(false); });
  };
  return (
    <Modal title={t("knowledge.memory.newTopic")} open onOpenChange={(value) => !value && onClose()}>
      <Modal.Content>
        <SettingsCard>
          <InputField colors={colors} label={t("common.name")} hint={t("knowledge.memory.topicNameHint")} error={error} initialValue="" placeholder="projects" onChangeText={setTopic} />
        </SettingsCard>
        <SheetActions>
          <Button colors={colors} variant="ghost" label={t("common.cancel")} onPress={onClose} />
          <Button colors={colors} variant="default" label={t("common.create")} loading={creating} disabled={!name || !!error || creating} onPress={create} />
        </SheetActions>
      </Modal.Content>
    </Modal>
  );
}

/** One memory file in a sheet. Closing with unsaved edits asks before discarding them. */
function MemorySheet({ colors, botId, name, onChanged, onClose }: { colors: Colors; botId: string; name: string; onChanged(): void; onClose(): void }) {
  const read = useRpc(memoryReadRpc);
  const write = useRpc(memoryWriteRpc);
  const remove = useRpc(memoryDeleteRpc);
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const operationLock = useRef(false);
  const topic = name !== "MEMORY.md";
  const label = topic ? `memory/${name}` : name;
  const dirty = text !== null && text !== saved;
  const t = useStrings(panelStrings);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    void read({ botId, name })
      .then(({ text: loaded, revision }) => {
        if (cancelled) return;
        setText(loaded);
        setSaved(loaded);
        setRevision(revision);
      })
      .catch((error: unknown) => { if (!cancelled) setLoadError(errorText(error)); });
    return () => {
      cancelled = true;
    };
  }, [botId, name, read, retry]);

  const close = async () => {
    if (dirty && !(await confirmDialog({ title: t("knowledge.memory.discardTitle"), message: t("knowledge.memory.discardMessage", { file: label }), confirmLabel: t("knowledge.memory.discard"), destructive: true }))) return;
    onClose();
  };

  const save = async () => {
    if (text === null || operationLock.current) return;
    operationLock.current = true;
    setSaving(true);
    try {
      await write({ botId, name, text, expectedRevision: revision });
      setSaved(text);
      onChanged();
      onClose();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      operationLock.current = false;
      setSaving(false);
    }
  };

  const destroy = async () => {
    if (text === null || operationLock.current) return;
    operationLock.current = true;
    try {
      const confirmed = await confirmDialog({ title: t("knowledge.memory.deleteTopicTitle"), message: t("knowledge.memory.deleteTopicMessage", { file: label }), confirmLabel: t("common.delete"), destructive: true });
      if (!confirmed) return;
      setSaving(true);
      await remove({ botId, name, expectedRevision: revision });
      onChanged(); onClose();
    } catch (error) { toast.error(errorText(error)); }
    finally { operationLock.current = false; setSaving(false); }
  };

  return (
    <Modal title={label} open onOpenChange={(value) => !value && void close()}>
      <Modal.Content>
        {loadError ? <Alert colors={colors} variant="error" title={t("knowledge.memory.readError")} description={loadError} actionLabel={t("common.retry")} onAction={() => setRetry((value) => value + 1)} /> : text === null ? (
          <SettingsCard>
            <View style={{ minHeight: 320, alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator size="small" color={colors.foregroundMuted} />
            </View>
          </SettingsCard>
        ) : (
          <FormTextArea colors={colors} monospace accessibilityLabel={t("knowledge.memory.contents", { file: label })} value={text} onChangeText={setText} minHeight={320} placeholder={t("knowledge.memory.placeholder")} />
        )}
        <SheetActions leading={topic ? <Button colors={colors} variant="ghost" label={t("common.delete")} icon="Trash2" disabled={saving || text === null} onPress={() => void destroy()} /> : null}>
          <Button colors={colors} variant="ghost" label={t("common.reset")} disabled={!dirty || saving} onPress={() => setText(saved)} />
          <Button colors={colors} variant="default" label={saving ? t("knowledge.memory.saving") : t("common.save")} disabled={!dirty || saving} onPress={() => void save()} />
        </SheetActions>
      </Modal.Content>
    </Modal>
  );
}

// ---------------------------------------------------------------- playbooks

/** OpenMausBot's playbooks: step-by-step guidance a chat gets when its first message mentions a trigger. */
export function PlaybooksSection({ colors, bot, onPatch }: PanelProps) {
  const [editing, setEditing] = useState<Playbook | "new" | null>(null);
  const t = useStrings(panelStrings);
  const save = (playbook: Playbook) => {
    onPatch({ playbooks: bot.playbooks.some((entry) => entry.id === playbook.id) ? bot.playbooks.map((entry) => (entry.id === playbook.id ? playbook : entry)) : [...bot.playbooks, playbook] });
    setEditing(null);
  };
  const remove = async (playbook: Playbook) => {
    if (!(await confirmDialog({ title: t("knowledge.playbooks.deleteTitle"), message: t("common.deleteCannotUndo", { name: playbook.name }), confirmLabel: t("common.delete"), destructive: true }))) return;
    onPatch({ playbooks: bot.playbooks.filter((entry) => entry.id !== playbook.id) });
    setEditing(null);
  };
  return (
    <>
      <SettingsSection
        title={t("knowledge.playbooks.title")}
        info={t("knowledge.playbooks.info")}
        trailing={<SectionLink colors={colors} label={t("knowledge.playbooks.new")} onPress={() => setEditing("new")} />}
      >
        <SettingsCard>
          {bot.playbooks.length === 0 ? <CardNote colors={colors} text={t("knowledge.playbooks.empty")} /> : null}
          {bot.playbooks.map((playbook) => (
            <DrillRow
              key={playbook.id}
              colors={colors}
              label={playbook.name || t("knowledge.playbooks.untitled")}
              hint={playbook.triggers.length ? t("knowledge.playbooks.triggers", { triggers: playbook.triggers.join(", ") }) : t("knowledge.playbooks.noTriggers")}
              onPress={() => setEditing(playbook)}
            />
          ))}
        </SettingsCard>
      </SettingsSection>
      {editing ? <PlaybookSheet colors={colors} playbook={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSave={save} onDelete={editing === "new" ? undefined : () => void remove(editing)} /> : null}
    </>
  );
}

function PlaybookSheet({ colors, playbook, onClose, onSave, onDelete }: { colors: Colors; playbook: Playbook | null; onClose(): void; onSave(playbook: Playbook): void; onDelete?: () => void }) {
  const [name, setName] = useState(playbook?.name ?? "");
  const [triggers, setTriggers] = useState(playbook?.triggers.join(", ") ?? "");
  const [instructions, setInstructions] = useState(playbook?.instructions ?? "");
  const parsed = parseTriggers(triggers);
  const canSave = !!name.trim() && parsed.length > 0 && !!instructions.trim();
  const t = useStrings(panelStrings);
  return (
    <Modal title={playbook ? t("knowledge.playbooks.edit") : t("knowledge.playbooks.new")} open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content contentContainerStyle={{ gap: 0 }}>
        <View style={{ marginBottom: 24 }}>
          <SettingsCard>
            <InputField colors={colors} label={t("common.name")} initialValue={name} placeholder={t("knowledge.playbooks.namePlaceholder")} onChangeText={setName} />
            <InputField colors={colors} label={t("knowledge.playbooks.triggerWords")} hint={t("knowledge.playbooks.triggerHint")} initialValue={triggers} placeholder={t("knowledge.playbooks.triggerPlaceholder")} onChangeText={setTriggers} />
            <TextAreaField colors={colors} label={t("knowledge.playbooks.steps")} hint={t("knowledge.playbooks.stepsHint")} value={instructions} onChangeText={setInstructions} minHeight={240} placeholder={t("knowledge.playbooks.stepsPlaceholder")} />
          </SettingsCard>
        </View>
        <SheetActions leading={onDelete ? <Button colors={colors} variant="ghost" label={t("common.delete")} icon="Trash2" onPress={onDelete} /> : null}>
          <Button colors={colors} variant="ghost" label={t("common.cancel")} onPress={onClose} />
          <Button
            colors={colors}
            variant="default"
            label={t("common.save")}
            disabled={!canSave}
            onPress={() => onSave({ id: playbook?.id ?? newPlaybookId(), name: name.trim().slice(0, 80), triggers: parsed, instructions })}
          />
        </SheetActions>
      </Modal.Content>
    </Modal>
  );
}
