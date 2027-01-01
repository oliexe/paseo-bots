import type { PluginTheme } from "@getpaseo/plugin";
import type { PaseoAgent, PaseoAgentSendOptions } from "../paseo";
import { useRpc } from "@getpaseo/plugin/client";
import { AgentChat, Icon, Modal, SettingsAction, SettingsCard, SettingsRow, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { ActivityIndicator, Platform, Pressable, Text, View, useWindowDimensions, type TextInput as NativeTextInput } from "react-native";
import { newAttachmentId, normalizeMimeType, preflightFile, toWire, type ComposerAttachment } from "../../shared/attachments";
import type { Bot } from "../../shared/bot";
import { formatProviderModel } from "../../shared/chat";
import { uploadRpc } from "../../shared/rpc";
import { expandLearn, LEARN_COMMAND } from "../../shared/skills";
import { AttachmentPill, PendingAttachmentPill } from "../AttachmentPill";
import type { BotHost } from "../data";
import { homeIndicatorInset } from "../keyboard";
import { CONTENT_MAX_WIDTH, errorText, nativeTokens, placeholderColor, useHover } from "../native";
import { newMessageId, rememberSent } from "../sent-attachments";
import type { PendingUserMessage } from "../useChat";
import { ComposerRecall, selectSentMessages, type RecallEntry } from "./composer/recall";
import { stopAgent } from "../stop-agent";
import { measureAnchor, useMenu, type MenuEntry } from "../ui/Menu";
import { decodeUtf8, domNode, focusWithRetries, listenForFileDrop, listenForImagePaste, pickFileHandles, surfaceIsVisible, type FileHandle } from "../web";
import { content, ui } from "../typography";
import type { ChatPaneProps, OutgoingMessage } from "../ChatPane";
import type { AgentStepsLevel } from "./stream/model";
import { CommandMenu } from "./composer/CommandMenu";
import { ContextMeter } from "./composer/ContextMeter";
import { AgentControls } from "./composer/AgentControls";
import type { PickerRefreshResult } from "./composer/ModelProfilePicker";
import { ProfileEditorModal } from "./composer/ProfileEditorModal";
import {
  applyOptimisticControlPatch,
  draftOverrideFromPatch,
  nextCycleId,
  nextCycleModeId,
  resolveChatControls,
  resolveComposerControlShortcut,
  stagedSwitchFromPatch,
  type ChatConfigPatch,
  type ChatControlOverride,
  type PickerAgentProfile,
  type ProviderCatalogEntry,
  type ProviderOptionControl,
  type StagedProviderSwitch,
} from "./composer/controls-logic";
import {
  COMPOSER_ACTION_SCOPE,
  COMPOSER_ACTIONS,
  hasPluginShortcuts,
  useBotActionHandler,
  useBotActionScope,
} from "./composer/shortcuts";
import { queueMessage, requeueFront, takeQueuedMessage, useDraftAttachmentPending, useDraftCreationPending, useDraftStore, useQueue, useQueueFailedPaused, useQueuePaused } from "./composer/drafts";
import { listenForDraftMutation, mutateDraft } from "./composer/draft-mutations";
import { beginDraftAttachments, draftCreationGuard, isDraftAttachmentPending, isDraftCreationPending } from "./composer/draft-creation";
import { isQueuePaused, setQueueFailedPaused, setQueuePaused } from "./composer/queue-pause";
import { useInputHeight } from "./composer/height";
import {
  activeTurnBehaviorFor,
  applyCommand,
  CLIENT_SLASH_COMMANDS,
  commandQuery,
  commandsAt,
  composerDraftKey,
  contextUsage,
  filterCommands,
  isImeComposing,
  MIN_INPUT_HEIGHT_NATIVE,
  MIN_INPUT_HEIGHT_WEB,
  resolveActiveSendBehavior,
  resolveAlternateAction,
  resolveClientSlashCommand,
  resolveComposerPadding,
  resolveDefaultAction,
  resolveEnterKey,
  resolveMaxInputHeight,
  resolvePrimaryAction,
  restoreFailedSend,
  shouldDrainQueue,
  queueDrainAfterRunning,
  submitAccessibilityLabel,
  type ClientSlashCommand,
  type ClientSlashCommandKind,
  type ComposerKeyEvent,
  type QueuedMessage,
  type QueueDrainState,
  type SendAction,
  type SlashCommand,
} from "./composer/logic";
import { useSendBehavior, useSendShortcut } from "./composer/storage";
import { tooltip } from "../ui/Tooltip";
import { useStrings } from "../i18n";
import { chatStrings, chatText } from "../i18n/chat";

type Colors = PluginTheme["colors"];
type Permission = PaseoAgent["pendingPermissions"][number];

const web = Platform.OS === "web";
/** Paseo's palette: red-600 for the stop button, red-500 for inline send errors. */
const RED_600 = "#dc2626";
const RED_500 = "#ef4444";

interface ComposerProps {
  onActivity?(): void;
  colors: Colors;
  bot: Bot;
  host: BotHost;
  agentId: string | null;
  running: boolean;
  /** False while the surface is dormant or hidden; pauses automatic queue draining. */
  active?: boolean;
  layout: ChatPaneProps["layout"];
  keyboardOpen: boolean;
  /** The chat's live agent snapshot: pending permissions (stop), last usage (context meter). */
  agent?: PaseoAgent | null;
  /** Provider catalog entry for this chat's provider (models, thinking options, modes). */
  providerEntry?: ProviderCatalogEntry | null;
  /** Enabled providers on the host (for draft cross-provider switching & search). */
  providers?: readonly ProviderCatalogEntry[];
  /** Saved agent profiles on the host. */
  profiles?: readonly PickerAgentProfile[];
  providerControls?: { controls?: readonly ProviderOptionControl[]; options?: Record<string, unknown> } | null;
  onRefreshProviders?(): Promise<PickerRefreshResult | void>;
  onSaveProfile?(profile: PickerAgentProfile): Promise<void>;
  onDeleteProfile?(profileId: string): Promise<void>;
  onSetOptions?(options: Record<string, unknown>): Promise<void>;
  /** Unsent per-draft overrides when `agentId === null`. */
  draftOverride?: ChatControlOverride;
  onDraftOverride?(patch: ChatControlOverride): void;
  /** Updates model, thinking level or approval mode on a live local bot chat. */
  onConfigureChat?(patch: ChatConfigPatch): Promise<void>;
  /** True when the host supports switching providers mid-chat via `switchAgentProvider`. */
  supportsProviderSwitching?: boolean;
  /** Pending cross-provider switch staged for the next sent message on a live chat. */
  stagedSwitch?: StagedProviderSwitch | null;
  onStageSwitch?(next: StagedProviderSwitch | null): void;
  onSwitchProvider?(
    message: OutgoingMessage & { activeTurnBehavior?: "queue" },
    target: StagedProviderSwitch,
  ): Promise<void>;
  stepsLevel?: AgentStepsLevel;
  onStepsLevelChange?(level: AgentStepsLevel): void;
  onStart(message: OutgoingMessage): Promise<void>;
  /** Timeline entries for Up/Down arrow prompt recall in the open chat. */
  historyEntries?: readonly RecallEntry[];
  /** Shows an outgoing user message immediately before the daemon round-trip finishes. */
  onOptimisticSend?(targetAgentId: string, message: PendingUserMessage): void;
  /** Removes a pending optimistic message when delivery fails. */
  onOptimisticRollback?(targetAgentId: string, messageId: string): void;
  /** Triggers an immediate incremental timeline sync after delivery resolves. */
  onSent?(): void;
  forkId?: string;
  onAttachNative?(): void;
  onOpenInPaseo?(): void;
  onClientCommand?(kind: ClientSlashCommandKind): void | Promise<void>;
}

/** One composer per chat, so each chat keeps its own draft, height and queue. */
export function Composer(props: ComposerProps) {
  const draftKey = composerDraftKey(props.host.key, props.bot.id, props.agentId, props.forkId);
  return <ChatComposer key={draftKey} draftKey={draftKey} {...props} />;
}

/** submitAccessibilityLabel (pure, English) mapped to the translated label. */
const SUBMIT_LABELS: Record<string, "composer.interruptAgent" | "composer.queueMessage" | "composer.sendAndSteer" | "composer.sendAndInterrupt" | "composer.sendMessage"> = {
  "Interrupt agent": "composer.interruptAgent",
  "Queue message": "composer.queueMessage",
  "Send and steer": "composer.sendAndSteer",
  "Send and interrupt": "composer.sendAndInterrupt",
  "Send message": "composer.sendMessage",
};

const PLUGIN_COMMANDS: SlashCommand[] = [{ ...LEARN_COMMAND, kind: "command" }];

// Commands are listed per live session; cache them per agent for the session.
const commandCache = new Map<string, Promise<{ commands: SlashCommand[]; error: string | null }>>();

// Paseo's composer (composer/index.tsx + composer/input/input.tsx): the queue track and any
// send error above a surface1 card with a borderAccent frame, radius 16; attachment tray,
// auto-growing input, then a toolbar with "Add attachment" on the left and the context
// meter and send/stop button on the right.
function ChatComposer({
  onActivity,
  colors,
  bot,
  host,
  agentId,
  running,
  active = true,
  layout,
  keyboardOpen,
  agent,
  providerEntry,
  providers,
  profiles,
  providerControls,
  onRefreshProviders,
  onSaveProfile,
  onDeleteProfile,
  onSetOptions,
  draftOverride,
  onDraftOverride,
  onConfigureChat,
  supportsProviderSwitching = false,
  stagedSwitch = null,
  onStageSwitch,
  onSwitchProvider,
  stepsLevel,
  onStepsLevelChange,
  onStart,
  historyEntries,
  onOptimisticSend,
  onOptimisticRollback,
  onSent,
  onAttachNative,
  onOpenInPaseo,
  onClientCommand,
  draftKey,
}: ComposerProps & { draftKey: string }) {
  const t = useStrings(chatStrings);
  const toast = useToast();
  const menu = useMenu();
  const upload = useRpc(uploadRpc);
  const tokens = nativeTokens(colors);
  const { height: windowHeight } = useWindowDimensions();
  const drafts = useDraftStore();
  const creationPending = useDraftCreationPending(drafts, draftKey) && agentId === null;
  const attachmentsPending = useDraftAttachmentPending(drafts, draftKey) && agentId === null;
  const initial = useMemo(() => drafts.get(draftKey), [drafts, draftKey]);
  const [text, setText] = useState(initial?.text ?? "");
  // Caret from the input's selection events; null means the end of the draft.
  const [cursor, setCursor] = useState<number | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const [attachments, setAttachments] = useState<ComposerAttachment[]>(initial?.attachments ?? []);
  const [pending, setPending] = useState<{ id: string; name: string }[]>([]);
  const [processing, setProcessing] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopLock = useRef(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const pasteGuard = useRef<(() => boolean) | null>(null);
  const queuePaused = useQueuePaused(draftKey);
  const queueFailedPaused = useQueueFailedPaused(draftKey);
  const [drain, setDrain] = useState<QueueDrainState>(() => queuePaused ? "stopped" : queueFailedPaused ? "paused" : "idle");
  const [commandState, setCommandState] = useState<{ agentId: string; commands: SlashCommand[]; error: string | null } | null>(null);
  const [activeCommand, setActiveCommand] = useState(0);
  const [commandsDismissed, setCommandsDismissed] = useState(false);
  const [optimisticPatch, setOptimisticPatch] = useState<ChatConfigPatch | null>(null);
  const optimisticRef = useRef<ChatConfigPatch | null>(null);
  const pendingPatchRef = useRef<ChatConfigPatch>({});
  const pendingOptionsRef = useRef<Record<string, unknown>>({});
  const flushingRef = useRef(false);
  const [inputFocused, setInputFocused] = useState(false);

  const openModelRef = useRef<(() => void) | null>(null);
  const recallRef = useRef<ComposerRecall | null>(null);
  if (!recallRef.current) recallRef.current = new ComposerRecall();
  const historyEntriesRef = useRef(historyEntries);
  historyEntriesRef.current = historyEntries;

  const inputRef = useRef<NativeTextInput>(null);
  const outerRef = useRef<View>(null);
  const attachRef = useRef<View>(null);
  const mounted = useRef(true);
  const touched = useRef(false);
  const latest = useRef({ text, attachments });
  latest.current = { text, attachments };

  const sendBehavior = useSendBehavior();
  const sendShortcut = useSendShortcut();
  const permissions: Permission[] = agent?.pendingPermissions ?? [];
  const behavior = resolveActiveSendBehavior(sendBehavior, permissions.length > 0);
  const queue = useQueue(draftKey);
  const canQueue = agentId !== null;
  const desktopWeb = layout.platform === "web" && !layout.compact;
  const buttonIconSize = web ? 16 : 20;
  const hasAttachments = attachments.length > 0 || pending.length > 0;
  const hasContent = text.trim().length > 0 || attachments.length > 0;
  const loading = processing || creationPending || attachmentsPending || pending.length > 0;
  const canInterrupt = (running || permissions.length > 0) && agentId !== null && !!host.api;
  const canPressLoading = loading && canInterrupt;
  const sendDisabled = !host.api || (!canPressLoading && loading);
  const primary = resolvePrimaryAction({ hasContent, running, loading });
  const loadingRef = useRef(loading);
  loadingRef.current = loading;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // ------------------------------------------------------------ drafts

  const updateText = (next: string) => {
    touched.current = true;
    latest.current = { ...latest.current, text: next };
    setText(next);
    setCursor(null);
  };
  const updateAttachments = (update: (current: ComposerAttachment[]) => ComposerAttachment[]) => {
    touched.current = true;
    const next = update(latest.current.attachments);
    latest.current = { ...latest.current, attachments: next };
    setAttachments(next);
  };

  // Hydration uses the public device settings API. Edits and clears made while
  // it loads win over persisted drafts, and a slow load never overwrites typing.
  useEffect(() => {
    let alive = true;
    const hydrate = () => {
      if (!alive || touched.current) return;
      const draft = drafts.get(draftKey);
      latest.current = { text: draft?.text ?? "", attachments: draft?.attachments ?? [] };
      setText(latest.current.text);
      setAttachments(latest.current.attachments);
    };
    const remove = drafts.subscribe(hydrate);
    void drafts.load().then(hydrate).catch((error) => { if (alive) toast.error(errorText(error)); });
    return () => {
      alive = false;
      remove();
      if (touched.current) void drafts.flush().catch(() => {});
    };
  }, [drafts, draftKey]);

  useEffect(() => {
    if (touched.current) drafts.set(draftKey, latest.current);
  }, [draftKey, text, attachments]);

  // ------------------------------------------------------------ input

  const minHeight = web ? MIN_INPUT_HEIGHT_WEB : MIN_INPUT_HEIGHT_NATIVE;
  const inputHeight = useInputHeight(inputRef, text, minHeight, resolveMaxInputHeight(windowHeight), content());
  const focusInput = () => {
    if (web) focusWithRetries(() => domNode(inputRef.current));
    else inputRef.current?.focus();
  };
  // A controlled value change puts the caret at the end; restore it after a mid-draft command insert.
  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    if (caret === null) return;
    pendingCaret.current = null;
    if (web) domNode(inputRef.current)?.setSelectionRange?.(caret, caret);
    else inputRef.current?.setSelection(caret, caret);
  });

  useEffect(() => listenForDraftMutation(drafts, draftKey, {
    isActive: () => mounted.current && surfaceIsVisible(outerRef.current),
    read: () => latest.current,
    apply: (next, focus) => {
      touched.current = true;
      latest.current = next;
      setText(next.text);
      setAttachments(next.attachments);
      if (focus) focusInput();
    },
  }), [drafts, draftKey]);

  // Desktop web focuses the composer when a chat opens (Paseo's MessageInputAutoFocus).
  useEffect(() => (desktopWeb ? focusWithRetries(() => domNode(inputRef.current)) : undefined), []);

  // ------------------------------------------------------------ attachments

  const addFiles = async (files: FileHandle[]) => {
    if (agentId === null && isDraftCreationPending(drafts, draftKey)) {
      if (files.length) toast.error(t("drafts.waitForChat"));
      return;
    }
    const accepted: { file: FileHandle; kind: ComposerAttachment["kind"]; mimeType: string; pendingId: string }[] = [];
    for (const file of files) {
      const mimeType = normalizeMimeType(file.mimeType) || "application/octet-stream";
      // Size limits are checked before any bytes are read.
      const { kind, reason } = preflightFile(file.name, mimeType, file.size, host.isLocal);
      if (reason) {
        toast.error(`${file.name}: ${reason}`);
        continue;
      }
      accepted.push({ file, kind, mimeType, pendingId: newAttachmentId() });
    }
    if (accepted.length === 0) return;
    const release = agentId === null ? beginDraftAttachments(drafts, draftKey) : () => {};
    setPending((current) => [...current, ...accepted.map((entry) => ({ id: entry.pendingId, name: entry.file.name }))]);
    try {
      for (const { file, kind, mimeType, pendingId } of accepted) {
        try {
          const base64 = await file.readBase64();
          let attachment: ComposerAttachment;
          if (kind === "image") attachment = { kind, id: newAttachmentId(), name: file.name, mimeType, size: file.size, data: base64 };
          else if (kind === "text") attachment = { kind, id: newAttachmentId(), name: file.name, size: file.size, text: decodeUtf8(base64) };
          else {
            const stored = await upload({ botId: bot.id, fileName: file.name, dataBase64: base64 });
            attachment = { kind, id: newAttachmentId(), name: file.name, mimeType, size: stored.size, path: stored.path };
          }
          await mutateDraft(drafts, draftKey, (current) => ({ ...current, attachments: [...current.attachments, attachment] }));
        } catch (error) {
          toast.error(error instanceof Error ? error.message : t("composer.failedToUpload"));
        } finally {
          if (mounted.current) setPending((current) => current.filter((entry) => entry.id !== pendingId));
        }
      }
    } finally { release(); }
  };

  const addFilesRef = useRef(addFiles);
  addFilesRef.current = addFiles;

  const pick = async (accept?: string) => {
    try {
      if (agentId === null && isDraftCreationPending(drafts, draftKey)) return;
      const stillCurrent = draftCreationGuard(drafts, draftKey);
      const files = await pickFileHandles({ accept });
      if (agentId === null && files.length && !stillCurrent()) {
        toast.error(t("composer.chatChangedFiles"));
        return;
      }
      await addFiles(files);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("composer.failedToUpload"));
    }
  };

  const openAttachMenu = async () => {
    if (agentId === null && isDraftCreationPending(drafts, draftKey)) return;
    const anchor = await measureAnchor(attachRef);
    if (!anchor || (agentId === null && isDraftCreationPending(drafts, draftKey))) return;
    // Paseo's order: Add image, Paste image (phones), issues/PRs, plugin sources, Upload file.
    // Plugins can't read the clipboard or open pickers on phones, so pasting text stands in there.
    const entries: MenuEntry[] = layout.platform === "web"
      ? [
          { label: t("composer.addImage"), icon: "Image", onSelect: () => void pick("image/*") },
          { label: t("composer.uploadFile"), icon: "Paperclip", onSelect: () => void pick() },
        ]
      : [{ label: t("composer.pasteText"), icon: "ClipboardPaste", onSelect: () => {
          if (agentId === null && isDraftCreationPending(drafts, draftKey)) return;
          pasteGuard.current = draftCreationGuard(drafts, draftKey);
          setPasting(true);
        } }];
    if (layout.platform !== "web" && host.online) {
      const internal = typeof AgentChat === "function";
      const onSelect = internal ? onAttachNative : onOpenInPaseo;
      if (onSelect) entries.push({ label: t("composer.attachPaseo"), icon: internal ? "Paperclip" : "ExternalLink", onSelect });
    }
    menu.open({ anchor, align: "start", width: 220, title: t("composer.addAttachment"), entries });
  };

  // Web: pasting images into the input attaches them.
  useEffect(() => listenForImagePaste(domNode(inputRef.current), (files) => void addFilesRef.current(files)), []);

  // Web: dropping files anywhere on the chat pane attaches them (Paseo's FileDropZone).
  useEffect(() => {
    const own = domNode(outerRef.current);
    return listenForFileDrop(own?.parentElement ?? own, {
      label: chatText("composer.dropFiles"),
      background: colors.surface0,
      foreground: colors.foreground,
      isEnabled: () => !loadingRef.current && !!host.api && (agentId !== null || !isDraftCreationPending(drafts, draftKey)),
      onFiles: (files) => void addFilesRef.current(files),
    });
  }, [colors.surface0, colors.foreground, host.api]);

  // ------------------------------------------------------------ sending

  const deliver = async (message: { text: string; attachments: ComposerAttachment[] }) => {
    const typed = message.text.trim();
    // /learn only works where the plugin's tools are mounted (bots on this host).
    const outgoing = (agentId && host.isLocal ? expandLearn(typed) : null) ?? (typed || "See the attached files.");
    const messageId = newMessageId();
    const wire = toWire(message.attachments);
    rememberSent(messageId, outgoing, message.attachments);
    const sendWithOptimistic = async (targetAgentId: string, task: () => Promise<void>) => {
      onOptimisticSend?.(targetAgentId, { messageId, text: outgoing, timestamp: new Date().toISOString() });
      try {
        await task();
        onSent?.();
      } catch (error) {
        onOptimisticRollback?.(targetAgentId, messageId);
        throw error;
      }
    };
    if (agentId && activeStagedSwitch && onSwitchProvider) {
      await sendWithOptimistic(agentId, () =>
        onSwitchProvider(
          { text: outgoing, messageId, ...wire, ...(running ? { activeTurnBehavior: "queue" as const } : {}) },
          activeStagedSwitch,
        ),
      );
      return;
    }
    if (agentId && host.api) {
      const targetAgentId = agentId;
      // `activeTurnBehavior` is forwarded to the daemon as-is (send_agent_message_request).
      const options = {
        messageId,
        activeTurnBehavior: activeTurnBehaviorFor(sendBehavior),
        ...(wire.images.length ? { images: wire.images } : {}),
        ...(wire.attachments.length ? { attachments: wire.attachments } : {}),
      } as PaseoAgentSendOptions;
      await sendWithOptimistic(targetAgentId, () => host.api!.agents.ref(targetAgentId).send(outgoing, options));
    } else {
      await onStart({ text: outgoing, messageId, ...wire });
    }
  };

  const errorMessage = (error: unknown) => (error instanceof Error && error.message ? error.message : t("composer.failedToSend"));

  // composer/submit.ts: clear at once so typing can continue, put everything back on failure.
  const send = async () => {
    if (agentId === null && (isDraftCreationPending(drafts, draftKey) || isDraftAttachmentPending(drafts, draftKey))) return;
    const message = { text: text.trim(), attachments };
    if ((!message.text && message.attachments.length === 0) || !host.api) return;
    updateText("");
    updateAttachments(() => []);
    setSendError(null);
    setProcessing(true);
    setQueuePaused(draftKey, false);
    setQueueFailedPaused(draftKey, false);
    if (drain === "paused" || drain === "stopped") setDrain("idle");
    try {
      await deliver(message);
      // Give the agent a moment to report the new turn before any queued message drains.
      if (agentId && mounted.current) setDrain((current) => (current === "idle" ? "awaiting" : current));
    } catch (error) {
      try { await mutateDraft(drafts, draftKey, (current) => restoreFailedSend(message, current)); }
      catch (recoveryError) { toast.error(errorText(recoveryError)); }
      if (mounted.current && surfaceIsVisible(outerRef.current)) setSendError(errorMessage(error));
      else toast.error(errorMessage(error));
    } finally {
      if (mounted.current) setProcessing(false);
    }
  };

  const enqueue = () => {
    const message = { text: text.trim(), attachments };
    if (!message.text && message.attachments.length === 0) return;
    queueMessage(draftKey, { id: newMessageId(), ...message });
    updateText("");
    updateAttachments(() => []);
  };

  const runClientCommand = async (command: ClientSlashCommand) => {
    if (!agentId || !host.api || !onClientCommand || loading) return;
    updateText("");
    updateAttachments(() => []);
    drafts.set(draftKey, { text: "", attachments: [] });
    setCommandsDismissed(true);
    setSendError(null);
    setQueuePaused(draftKey, true);
    setQueueFailedPaused(draftKey, false);
    setDrain("stopped");
    let pending = false;
    try {
      const result = onClientCommand(command.clientKind);
      if (result && typeof (result as Promise<void>).then === "function") {
        pending = true;
        setProcessing(true);
        await result;
      }
    } catch (error) {
      if (mounted.current && surfaceIsVisible(outerRef.current)) setSendError(errorMessage(error));
      else toast.error(errorMessage(error));
    } finally {
      if (pending && mounted.current) setProcessing(false);
    }
  };

  const run = (action: SendAction) => {
    if (action === "none") return;
    const clientCommand = agentId && onClientCommand ? resolveClientSlashCommand({ text, hasAttachments }) : null;
    if (clientCommand) {
      void runClientCommand(clientCommand);
      return;
    }
    if (action === "queue") enqueue();
    else if (action === "send") void send();
  };
  const defaultAction = () => run(resolveDefaultAction({ behavior, running, canQueue }));
  const alternateAction = () => run(resolveAlternateAction({ behavior, running, canQueue }));

  // Queued messages go out one at a time whenever the agent is idle (Paseo drains on "stopped running").
  useEffect(() => {
    setDrain((current) =>
      queuePaused
        ? "stopped"
        : queueFailedPaused
          ? "paused"
          : current === "stopped" || current === "paused"
            ? "idle"
            : current,
    );
  }, [queuePaused, queueFailedPaused]);
  useEffect(() => {
    const next = queueDrainAfterRunning(drain, running);
    if (next !== drain) {
      if (drain === "paused" && next === "idle") setQueueFailedPaused(draftKey, false);
      setDrain(next);
    }
  }, [running, drain, draftKey]);
  useEffect(() => {
    if (drain !== "awaiting") return;
    const timer = setTimeout(() => setDrain((current) => (current === "awaiting" ? "idle" : current)), 4000);
    return () => clearTimeout(timer);
  }, [drain]);
  const draining = useRef(false);
  useEffect(() => {
    const inFlight = !active || draining.current || drain !== "idle" || processing || queuePaused || queueFailedPaused;
    if (!shouldDrainQueue({ running, queued: queue.length, inFlight, hasAgent: agentId !== null && !!host.api })) return;
    const next = takeQueuedMessage(draftKey, queue[0]!.id);
    if (!next) return;
    draining.current = true;
    setDrain("sending");
    deliver(next)
      .then(() => mounted.current && setDrain((current) => current === "stopped" ? current : "awaiting"))
      .catch((error: unknown) => {
        if (!isQueuePaused(draftKey)) setQueueFailedPaused(draftKey, true);
        requeueFront(draftKey, next);
        if (!mounted.current) return;
        setSendError(errorMessage(error));
        setDrain((current) => current === "stopped" ? current : "paused");
      })
      .finally(() => {
        draining.current = false;
      });
  }, [active, running, queue, drain, processing, agentId, host.api, queuePaused, queueFailedPaused]);

  const sendQueuedNow = async (item: QueuedMessage) => {
    if (!host.api || !takeQueuedMessage(draftKey, item.id)) return;
    setSendError(null);
    setQueuePaused(draftKey, false);
    setQueueFailedPaused(draftKey, false);
    setDrain("sending");
    try {
      await deliver(item);
      if (mounted.current) setDrain((current) => current === "stopped" ? current : "awaiting");
    } catch (error) {
      if (!isQueuePaused(draftKey)) setQueueFailedPaused(draftKey, true);
      requeueFront(draftKey, item);
      if (mounted.current) { setSendError(errorMessage(error)); setDrain((current) => current === "stopped" ? current : "paused"); }
    }
  };

  const editQueued = (item: QueuedMessage) => {
    if (!takeQueuedMessage(draftKey, item.id)) return;
    updateText(item.text);
    updateAttachments(() => item.attachments);
    focusInput();
  };

  // ------------------------------------------------------------ stop

  // The public reload API interrupts active work while preserving this chat's history.
  const stop = async () => {
    if (!canInterrupt || !agentId || !host.api || stopLock.current) return;
    stopLock.current = true;
    setStopping(true);
    setQueuePaused(draftKey, true);
    setQueueFailedPaused(draftKey, false);
    setDrain("stopped");
    try {
      await stopAgent(host.api, agentId);
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      stopLock.current = false;
      if (mounted.current) setStopping(false);
    }
    focusInput();
  };

  // ------------------------------------------------------------ /commands

  // Selection events lag typing by a render; without one yet, assume the caret is at the end.
  const slash = agentId ? commandQuery(text, cursor ?? text.length) : null;
  const query = slash?.query ?? null;
  const commandsVisible = query !== null && !commandsDismissed;
  useEffect(() => {
    if (query === null) setCommandsDismissed(false);
    setActiveCommand(0);
  }, [query]);
  useEffect(() => {
    if (!commandsVisible || !agentId || !host.api || commandState?.agentId === agentId) return;
    const api = host.api;
    let promise = commandCache.get(agentId);
    if (!promise) {
      promise = api.agents
        .ref(agentId)
        .commands()
        .then((result) => ({ commands: result.commands as SlashCommand[], error: result.error }))
        .catch((error: unknown) => ({ commands: [], error: errorText(error) }));
      commandCache.set(agentId, promise);
      // Don't cache failures: the next chat visit asks again.
      void promise.then((result) => result.error && commandCache.delete(agentId));
    }
    let alive = true;
    void promise.then((result) => alive && setCommandState({ agentId, ...result }));
    return () => {
      alive = false;
    };
  }, [commandsVisible, agentId, host.api]);
  const providerCommands = commandState?.agentId === agentId ? commandState.commands : [];
  const clientCommands: readonly SlashCommand[] =
    commandsVisible && onClientCommand
      ? CLIENT_SLASH_COMMANDS.map((command) => ({
          ...command,
          description:
            command.clientKind === "replace-agent-with-draft"
              ? t("composer.clientCommands.freshDraft")
              : t("composer.clientCommands.archiveChat"),
        }))
      : [];
  const localCommands: readonly SlashCommand[] = [...clientCommands, ...(host.isLocal ? PLUGIN_COMMANDS : [])];
  const commandList = commandsVisible && slash ? filterCommands(commandsAt(slash.position, localCommands, providerCommands), slash.query) : [];
  // A "/" mid-sentence is often a path or a ratio, not a skill: open the menu there only when a skill matches.
  const menuVisible = commandsVisible && !(slash?.position === "inline" && commandState?.agentId === agentId && !commandState.error && commandList.length === 0);
  const selectCommand = (command: SlashCommand) => {
    if (command.clientKind && command.execution === "immediate" && agentId && host.api && onClientCommand && !loading && !hasAttachments) {
      void runClientCommand(command as ClientSlashCommand);
      return;
    }
    if (!slash) return;
    const next = applyCommand(text, slash, command);
    updateText(next.text);
    setCursor(next.cursor);
    pendingCaret.current = next.cursor;
    setCommandsDismissed(true);
    focusInput();
  };

  // ------------------------------------------------------------ controls & shortcuts

  const showControls = providerEntry !== undefined || Boolean(agent);
  const [editingProfile, setEditingProfile] = useState<PickerAgentProfile | null | undefined>(undefined);
  const activeStagedSwitch =
    agentId && host.isLocal && supportsProviderSwitching && stagedSwitch && agent?.provider && stagedSwitch.provider !== agent.provider
      ? stagedSwitch
      : null;
  const baseControls = useMemo(
    () =>
      resolveChatControls({
        bot,
        agent,
        providerEntry,
        draftOverride,
        stagedSwitch: activeStagedSwitch,
        draftControls: providerControls,
        isLocal: host.isLocal,
        fallbackModelLabel: t("composer.controls.defaultModel"),
      }),
    [bot, agent, providerEntry, draftOverride, activeStagedSwitch, providerControls, host.isLocal, t],
  );
  const controls = useMemo(
    () => applyOptimisticControlPatch(baseControls, agentId !== null && !activeStagedSwitch ? optimisticPatch : null),
    [baseControls, optimisticPatch, agentId, activeStagedSwitch],
  );

  const flushLivePatches = async () => {
    if (flushingRef.current || (!onConfigureChat && !onSetOptions)) return;
    flushingRef.current = true;
    try {
      while (mounted.current) {
        const nextPatch = pendingPatchRef.current;
        const nextOptions = pendingOptionsRef.current;
        const hasPatch = Object.keys(nextPatch).length > 0;
        const hasOptions = Object.keys(nextOptions).length > 0;
        if (!hasPatch && !hasOptions) break;
        pendingPatchRef.current = {};
        pendingOptionsRef.current = {};
        if (hasPatch && onConfigureChat) await onConfigureChat(nextPatch);
        if (hasOptions && onSetOptions) await onSetOptions(nextOptions);
      }
    } catch (error) {
      pendingPatchRef.current = {};
      pendingOptionsRef.current = {};
      optimisticRef.current = null;
      if (mounted.current) {
        setOptimisticPatch(null);
        toast.error(t("composer.controls.updateError", { error: errorText(error) }));
      }
    } finally {
      flushingRef.current = false;
      if (mounted.current) {
        if (Object.keys(pendingPatchRef.current).length > 0 || Object.keys(pendingOptionsRef.current).length > 0) {
          void flushLivePatches();
        } else {
          optimisticRef.current = null;
          setOptimisticPatch(null);
        }
      }
    }
  };

  const applyControlPatch = (patch: ChatConfigPatch, optionsPatch?: Record<string, unknown>) => {
    if (!controls.canEdit) return;
    const hasOptions = Boolean(optionsPatch && Object.keys(optionsPatch).length > 0);
    if (agentId === null) {
      onDraftOverride?.({
        ...draftOverrideFromPatch(patch, controls.models),
        ...(hasOptions ? { options: { ...(draftOverride?.options ?? {}), ...optionsPatch } } : {}),
      });
      return;
    }
    if (activeStagedSwitch && onStageSwitch) {
      onStageSwitch({
        ...stagedSwitchFromPatch(activeStagedSwitch, patch, controls.models),
        ...(hasOptions ? { options: { ...(activeStagedSwitch.options ?? {}), ...optionsPatch } } : {}),
      });
      return;
    }
    const hasConfigPatch = Object.keys(patch).length > 0;
    if ((!hasConfigPatch || !onConfigureChat) && (!hasOptions || !onSetOptions)) return;
    if (hasConfigPatch) {
      const nextOptimistic: ChatConfigPatch = { ...(optimisticRef.current ?? {}), ...patch };
      optimisticRef.current = nextOptimistic;
      setOptimisticPatch(nextOptimistic);
      pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
    }
    if (hasOptions) {
      pendingOptionsRef.current = { ...pendingOptionsRef.current, ...optionsPatch };
    }
    void flushLivePatches();
  };

  const cycleThinking = () => {
    const activeThinkingId =
      optimisticRef.current?.thinkingOptionId !== undefined ? optimisticRef.current.thinkingOptionId : controls.thinkingOptionId;
    const next = nextCycleId(controls.thinkingOptions, activeThinkingId);
    if (next) applyControlPatch({ thinkingOptionId: next });
  };

  const cycleMode = () => {
    const activeModeId = optimisticRef.current?.modeId !== undefined ? optimisticRef.current.modeId : controls.modeId;
    const skipUnattended =
      agentId !== null &&
      !activeStagedSwitch &&
      (running || agent?.status === "initializing" || permissions.length > 0);
    const next = nextCycleModeId(controls.modes, activeModeId, {
      skipUnattended,
      providerModes: providerEntry?.modes,
    });
    if (next) applyControlPatch({ modeId: next });
  };

  const archived = Boolean(agent?.archivedAt);
  const canSwitchProvider = agentId === null || (!archived && Boolean(host.isLocal && supportsProviderSwitching && onStageSwitch && onSwitchProvider));
  const canConfigureBaseProvider = host.isLocal && !archived;
  const canOpenModelPicker =
    (controls.canEdit && controls.models.length > 0) ||
    (canSwitchProvider && ((providers?.length ?? 0) > 1 || (profiles?.length ?? 0) > 0));

  const hasEditableControls = controls.canEdit || canOpenModelPicker;
  const shortcutScope = useBotActionScope(COMPOSER_ACTION_SCOPE, { active: showControls && hasEditableControls && inputFocused });
  useBotActionHandler(
    COMPOSER_ACTIONS.modelToggle,
    () => openModelRef.current?.(),
    { enabled: showControls && canOpenModelPicker, scope: shortcutScope },
  );
  useBotActionHandler(
    COMPOSER_ACTIONS.effortCycle,
    cycleThinking,
    { enabled: showControls && controls.canEdit && controls.thinkingOptions.length >= 2, scope: shortcutScope },
  );
  useBotActionHandler(
    COMPOSER_ACTIONS.modeCycle,
    cycleMode,
    { enabled: showControls && controls.canEdit && controls.modes.length >= 2, scope: shortcutScope },
  );

  // ------------------------------------------------------------ keys

  const onKeyPress = (event: { nativeEvent: unknown; preventDefault?: () => void }) => {
    if (layout.platform !== "web") return;
    const key = event.nativeEvent as ComposerKeyEvent & { code?: string; altKey?: boolean; defaultPrevented?: boolean };
    if (isImeComposing(key)) return;
    const consume = (effect: () => void) => {
      event.preventDefault?.();
      effect();
    };
    const count = commandList.length;
    if (commandsVisible && count > 0) {
      if (key.key === "ArrowDown") return consume(() => setActiveCommand((index) => (index + 1) % count));
      if (key.key === "ArrowUp") return consume(() => setActiveCommand((index) => (index - 1 + count) % count));
      if ((key.key === "Enter" && !key.shiftKey) || (key.key === "Tab" && !key.shiftKey)) return consume(() => selectCommand(commandList[Math.min(activeCommand, count - 1)]!));
    }
    if (menuVisible && key.key === "Escape") return consume(() => setCommandsDismissed(true));
    // Paseo's Escape shortcut interrupts the agent.
    if (key.key === "Escape" && canInterrupt) return consume(() => void stop());
    if (!hasPluginShortcuts && showControls && hasEditableControls) {
      const shortcut = resolveComposerControlShortcut(key);
      if (shortcut === "model" && canOpenModelPicker) return consume(() => openModelRef.current?.());
      if (shortcut === "effort" && controls.canEdit && controls.thinkingOptions.length >= 2) return consume(cycleThinking);
      if (shortcut === "mode" && controls.canEdit && controls.modes.length >= 2) return consume(cycleMode);
    }
    if (host.api && (key.key === "ArrowUp" || key.key === "ArrowDown")) {
      const node = domNode(inputRef.current) as { selectionStart?: number | null; selectionEnd?: number | null } | null;
      const selectionStart = typeof node?.selectionStart === "number" ? node.selectionStart : (cursor ?? text.length);
      const selectionEnd = typeof node?.selectionEnd === "number" ? node.selectionEnd : selectionStart;
      const recalled = recallRef.current!.handleKeyPress(
        key,
        { text, selectionStart, selectionEnd },
        () => selectSentMessages(historyEntriesRef.current),
      );
      if (recalled !== null) return consume(() => {
        setCommandsDismissed(true);
        updateText(recalled);
      });
    }
    const action = resolveEnterKey(key, { submitOnEnter: desktopWeb, running, canQueue, sendShortcut });
    // While a send or upload is in flight Enter falls through to a newline, like Paseo.
    if (!action || sendDisabled || loading) return;
    consume(action === "alternate" ? alternateAction : defaultAction);
  };

  // ------------------------------------------------------------ render

  const bottomInset = keyboardOpen ? 0 : homeIndicatorInset();
  const padding = resolveComposerPadding(layout, keyboardOpen);
  const usage = contextUsage(agent?.lastUsage);
  const placeholder = agentId ? (layout.compact ? t("composer.placeholderCompact") : t("composer.placeholder", { name: bot.name })) : t("composer.messageBot", { name: bot.name });
  const submitLabel = SUBMIT_LABELS[submitAccessibilityLabel({ canPressLoading, behavior, running })];
  const webInputStyle = web ? ({ lineHeight: content() * 1.4, outlineStyle: "none", outlineWidth: 0 } as object) : null;

  return (
    <View ref={outerRef} collapsable={false} style={{ width: "100%", minHeight: 75, alignItems: "center", paddingHorizontal: 16, paddingBottom: padding.bottom + bottomInset, flexShrink: 1 }}>
      <View style={{ width: "100%", maxWidth: CONTENT_MAX_WIDTH, gap: 12, flexShrink: 1 }}>
        {queue.length > 0 ? (
          <View style={{ gap: 8 }}>
            {drain === "stopped" || drain === "paused" ? <Text style={{ color: colors.foregroundMuted, fontSize: ui(12) }}>{t("composer.queuePaused")}</Text> : null}
            {queue.map((item) => (
              <QueuedRow key={item.id} colors={colors} item={item} onEdit={() => editQueued(item)} onSendNow={() => void sendQueuedNow(item)} />
            ))}
          </View>
        ) : null}
        {sendError ? (
          <Text accessibilityRole="alert" style={{ color: RED_500, fontSize: ui(14) }}>
            {sendError}
          </Text>
        ) : null}
        <View style={{ position: "relative", width: "100%", flexShrink: 1 }}>
          {menuVisible ? (
            <CommandMenu
              colors={colors}
              commands={commandList}
              activeIndex={activeCommand}
              loading={commandState?.agentId !== agentId}
              error={commandState?.agentId === agentId ? commandState.error : null}
              onHover={setActiveCommand}
              onSelect={selectCommand}
            />
          ) : null}
          <View
            style={{
              flexShrink: 1,
              gap: 12,
              backgroundColor: colors.surface1,
              borderWidth: 1,
              borderColor: tokens.borderAccent,
              borderRadius: 16,
              paddingVertical: padding.vertical,
              paddingHorizontal: layout.compact ? 12 : 16,
            }}
          >
            {attachments.length > 0 || pending.length > 0 ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {attachments.map((attachment) => (
                  <AttachmentPill
                    key={attachment.id}
                    colors={colors}
                    attachment={attachment}
                    alwaysShowRemove={!web || layout.compact}
                    disabled={processing}
                    onRemove={() => updateAttachments((current) => current.filter((entry) => entry.id !== attachment.id))}
                  />
                ))}
                {pending.map((entry) => (
                  <PendingAttachmentPill key={entry.id} colors={colors} name={entry.name} />
                ))}
              </View>
            ) : null}
            {activeStagedSwitch ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: tokens.borderAccent,
                  backgroundColor: colors.surface2,
                  alignSelf: "flex-start",
                  maxWidth: "100%",
                }}
              >
                <Icon name="ArrowLeftRight" size={12} color={colors.accent} />
                <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: ui(12), color: colors.foreground }}>
                  {t("composer.controls.stagedSwitchNotice", {
                    target: formatProviderModel(activeStagedSwitch.provider, activeStagedSwitch.model, providers),
                  })}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("composer.controls.cancelSwitch")}
                  hitSlop={6}
                  onPress={() => onStageSwitch?.(null)}
                >
                  <Icon name="X" size={12} color={colors.foregroundMuted} />
                </Pressable>
              </View>
            ) : null}
            <TextInput
              ref={inputRef}
              accessibilityLabel={t("composer.messageBot", { name: bot.name })}
              value={text}
              onChangeText={(value) => { onActivity?.(); updateText(value); }}
              onSelectionChange={(event) => setCursor(event.nativeEvent.selection.end)}
              onFocus={() => { onActivity?.(); setInputFocused(true); }}
              onBlur={() => setInputFocused(false)}
              placeholder={placeholder}
              placeholderTextColor={placeholderColor(colors)}
              multiline
              scrollEnabled={inputHeight.scrollEnabled}
              editable={!!host.api}
              onKeyPress={onKeyPress}
              style={[
                { flexShrink: 1, width: "100%", color: colors.foreground, fontSize: content(), fontWeight: "normal", padding: 0, textAlignVertical: "top" },
                webInputStyle,
                inputHeight.style,
              ]}
            />
            <View style={{ flexShrink: 0, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginHorizontal: -6 }}>
              <View style={{ minWidth: 0, flexShrink: 1, flexGrow: 1, flexDirection: "row", alignItems: "flex-end" }}>
                <AttachButton colors={colors} anchorRef={attachRef} iconSize={buttonIconSize} disabled={!host.api || creationPending} onPress={() => void openAttachMenu()} />
                {showControls || (stepsLevel && onStepsLevelChange) ? (
                  <AgentControls
                    colors={colors}
                    hostId={host.isLocal ? undefined : host.key}
                    compact={layout.compact}
                    controls={controls}
                    baseProviderId={agent?.provider || controls.providerId}
                    canConfigureBaseProvider={canConfigureBaseProvider}
                    providers={providers}
                    profiles={profiles}
                    canSwitchProvider={canSwitchProvider}
                    onRefreshProviders={onRefreshProviders}
                    onOpenProfileEditor={onSaveProfile ? (profile) => setEditingProfile(profile) : undefined}
                    onSetOptions={(options) => void applyControlPatch({}, options)}
                    showAgentControls={showControls}
                    stepsLevel={stepsLevel}
                    onStepsLevelChange={onStepsLevelChange}
                    busy={false}
                    openModelRef={openModelRef}
                    onDraftOverride={onDraftOverride}
                    onStageSwitch={agentId !== null ? onStageSwitch : undefined}
                    onPatch={(patch, optionsPatch) => applyControlPatch(patch, optionsPatch)}
                  />
                ) : null}
              </View>
              <View style={{ flexShrink: 0, flexDirection: "row", alignItems: "center", gap: 4 }}>
                {agentId ? (
                  <View style={{ width: 28, height: 28, flexShrink: 0, alignItems: "center", justifyContent: "center" }}>
                    <ContextMeter
                      colors={colors}
                      usage={usage}
                      pending={agent?.status === "initializing" || running}
                      glyphSize={layout.compact ? 16 : buttonIconSize}
                    />
                  </View>
                ) : null}
                {primary === "send" ? (
                  <RoundButton
                    label={submitLabel ? t(submitLabel) : submitAccessibilityLabel({ canPressLoading, behavior, running })}
                    background={colors.accent}
                    disabled={sendDisabled}
                    onPress={canPressLoading ? () => void stop() : defaultAction}
                  >
                    {loading ? <ActivityIndicator size="small" color={colors.accentForeground} /> : <Icon name="ArrowUp" size={buttonIconSize} color={colors.accentForeground} />}
                  </RoundButton>
                ) : primary === "active" && canInterrupt ? (
                  <RoundButton label={stopping ? t("composer.cancelingAgent") : t("composer.stopAgent")} background={RED_600} disabled={stopping} onPress={() => void stop()}>
                    {stopping ? <ActivityIndicator size="small" color="#ffffff" /> : <FilledSquare size={buttonIconSize} />}
                  </RoundButton>
                ) : null}
              </View>
            </View>
          </View>
        </View>
      </View>
      {pasting ? (
        <PasteTextSheet
          colors={colors}
          onClose={() => setPasting(false)}
          onAttach={(pasted, title) => {
            if (agentId === null && (!pasteGuard.current?.() || isDraftCreationPending(drafts, draftKey))) {
              toast.error(t("composer.chatChangedText"));
              return;
            }
            updateAttachments((current) => [...current, { kind: "text", id: newAttachmentId(), name: title, size: pasted.length, text: pasted }]);
            setPasting(false);
          }}
        />
      ) : null}
      {editingProfile !== undefined && onSaveProfile ? (
        <ProfileEditorModal
          key={editingProfile?.id ?? "new"}
          colors={colors}
          profile={editingProfile}
          providers={providers ?? (providerEntry ? [providerEntry] : [])}
          defaultProvider={controls.providerId}
          onSave={onSaveProfile}
          onDelete={onDeleteProfile}
          onClose={() => setEditingProfile(undefined)}
        />
      ) : null}
    </View>
  );
}

/** Paseo's "Add attachment" trigger: 28 round, Plus muted, foreground and surface2 on hover. */
function AttachButton({ colors, anchorRef, iconSize, disabled, onPress }: { colors: Colors; anchorRef: RefObject<View | null>; iconSize: number; disabled: boolean; onPress(): void }) {
  const t = useStrings(chatStrings);
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("composer.addAttachment")}
      {...tooltip(t("composer.addAttachment"))}
      disabled={disabled}
      onPress={onPress}
      {...hoverProps}
      style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: hovered ? colors.surface2 : "transparent", opacity: disabled ? 0.5 : 1 }}
    >
      <View ref={anchorRef} collapsable={false} style={{ width: 28, height: 28, alignItems: "center", justifyContent: "center" }}>
        <Icon name="Plus" size={iconSize} color={hovered ? colors.foreground : colors.foregroundMuted} />
      </View>
    </Pressable>
  );
}

/** Paseo's 28pt round send / stop button. */
function RoundButton({ label, background, disabled, onPress, children }: { label: string; background: string; disabled: boolean; onPress(): void; children: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...tooltip(label)}
      disabled={disabled}
      onPress={onPress}
      style={{ width: 28, height: 28, borderRadius: 14, marginLeft: 4, alignItems: "center", justifyContent: "center", backgroundColor: background, opacity: disabled ? 0.5 : 1 }}
    >
      {children}
    </Pressable>
  );
}

/** Lucide's Square filled white (the plugin Icon has no fill): an 18/24 box with a 2/24 radius. */
function FilledSquare({ size }: { size: number }) {
  const side = Math.round((size * 18) / 24);
  return <View style={{ width: side, height: side, borderRadius: (size * 2) / 24, backgroundColor: "#ffffff" }} />;
}

/** Paseo's queued message row: text over two lines, a pencil to edit and an accent arrow to send now. */
function QueuedRow({ colors, item, onEdit, onSendNow }: { colors: Colors; item: QueuedMessage; onEdit(): void; onSendNow(): void }) {
  const t = useStrings(chatStrings);
  const label = item.text || item.attachments.map((attachment) => attachment.name).join(", ");
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        backgroundColor: colors.surface1,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <Text numberOfLines={2} ellipsizeMode="tail" style={{ flex: 1, color: colors.foreground, fontSize: ui(14) }}>
        {label}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("composer.editQueued")}
          {...tooltip(t("composer.edit"))}
          onPress={onEdit}
          style={{ width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface2 }}
        >
          <Icon name="Pencil" size={14} color={colors.foreground} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("composer.sendQueuedNow")}
          {...tooltip(t("composer.sendNow"))}
          onPress={onSendNow}
          style={{ width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent }}
        >
          <Icon name="ArrowUp" size={14} color={colors.accentForeground} />
        </Pressable>
      </View>
    </View>
  );
}

/** Phones have no file picker or clipboard access for plugins, so "Paste text" attaches pasted text there. */
function PasteTextSheet({ colors, onClose, onAttach }: { colors: Colors; onClose(): void; onAttach(text: string, title: string): void }) {
  const t = useStrings(chatStrings);
  const [text, setText] = useState("");
  const tokens = nativeTokens(colors);
  return (
    <Modal title={t("composer.pasteText")} open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content>
        <SettingsCard>
          <SettingsRow label={t("composer.paste.label")} hint={t("composer.paste.hint")}>
            <TextInput
              accessibilityLabel={t("composer.paste.input")}
              value={text}
              onChangeText={setText}
              multiline
              placeholder={t("composer.paste.placeholder")}
              placeholderTextColor={placeholderColor(colors)}
              style={{
                width: "100%",
                minHeight: 140,
                color: colors.foreground,
                backgroundColor: colors.surface1,
                borderColor: tokens.borderAccent,
                borderWidth: 1,
                borderRadius: 8,
                padding: 10,
                fontSize: ui(14),
                textAlignVertical: "top",
              }}
            />
          </SettingsRow>
          <SettingsAction label={t("composer.paste.action")} actionLabel={t("composer.paste.attach")} disabled={!text.trim()} onPress={() => onAttach(text, `Pasted text (${text.trim().split(/\s+/).length} words)`)} />
        </SettingsCard>
      </Modal.Content>
    </Modal>
  );
}
