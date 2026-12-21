import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Image, Pressable, Text, View } from "react-native";
import type { ComposerAttachment } from "../../../shared/attachments";
import { capMessageForRender, formatDuration, formatMessageTimestamp, utf8ByteLength } from "../../../shared/markdown";
import { appSignIns } from "../../../shared/apps";
import { proposalIdOf } from "../../../shared/proposals";
import { buildToolCallPresentation, type TaskActivity, type TaskEntry, type ToolCallDetail, type ToolCallStatus } from "../../../shared/tools";
import { AttachmentPill } from "../../AttachmentPill";
import { Markdown } from "../../Markdown";
import { CONTENT_MAX_WIDTH, nativeTokens } from "../../native";
import { StatusWaitingRing } from "../../BotSidebar";
import { canSpeak } from "../../speech";
import { scrollIntoView } from "../../web";
import { content, contentLine, ui } from "../../typography";
import { ToolCallDetailsContent } from "./details";
import { splitStreamingMarkdown, useRevealedText } from "./reveal";
import type { StreamRow, TurnFooterInfo } from "./model";
import { PlanCard } from "./PlanCard";
import { ConnectCard } from "./ConnectCard";
import { ProposalCard } from "./ProposalCard";
import { RoutineRunCard } from "./RoutineRunCard";
import { InteractionCard } from "./InteractionCard";
import { HandoffCard } from "./HandoffCard";
import { PluginItemCard } from "./PluginItemCard";
import { extractToolSources } from "../../../shared/tool-results";
import { SourceCards } from "./SourceCards";
import { GenuiBlock } from "./GenuiBlock";
import { useStrings } from "../../i18n";
import { chatStrings } from "../../i18n/chat";
import { CopyButton, ExpandableBadge, isWeb, MessageAction, SpeakButton, Spinner } from "./ui";

type Colors = PluginTheme["colors"];
type ImageAttachment = Extract<ComposerAttachment, { kind: "image" }>;

/** A card button with nowhere to post to (no agent, no send) resolves instead of crashing. */
const noopSend = async (_text: string): Promise<void> => {};

/** Paseo's STREAM_METADATA_FONT_SIZE: timestamps, durations and the live timer are a fixed 13. */
const METADATA_SIZE = 13;
const TIMESTAMP_REVEAL_MS = 3000;

export interface RowContext {
  colors: Colors;
  /** The full theme, for renderers that need more than colors (genui cards). */
  theme: PluginTheme;
  platform: "ios" | "android" | "web";
  /** Phone-sized layout: details open in a sheet, controls stay visible. */
  compact: boolean;
  cwd?: string;
  attachmentsFor(row: Extract<StreamRow, { kind: "user" }>): ComposerAttachment[];
  /** Opens another chat of the same bot (a routine run's own chat). */
  openChat?(agentId: string): void;
  openBotChat?(botId: string, agentId: string): void;
  /** Opens this chat in Paseo's own chat view, where other plugins' cards are interactive. */
  openInPaseo?(): void;
  agentId: string | null;
  /** Set for bots on this host. */
  botId: string | null;
  /** The bot's device voice for reading turns aloud; undefined hides the button. */
  voice?: string | null;
  /** Posts card buttons as the user to this chat's agent; a no-op when absent. */
  sendToAgent?(text: string): Promise<void>;
  /** Plays a card's audio through the client; null when unavailable. */
  playAudio?: ((dataUrl: string) => Promise<void>) | null;
  /** The row of the current find match. */
  highlightKey?: string | null;
  useDraft?(text: string): void;
  forkMessage?(row: import("./fork").ForkRow): void;
  quoteMessage?(row: Extract<StreamRow, { kind: "user" | "assistant" }>): void;
  bookmarkMessage?(row: Extract<StreamRow, { kind: "user" | "assistant" }>, saved: boolean): void;
  bookmarkedRows?: ReadonlySet<string>;
}

/** One stream item, laid out like Paseo's StreamItemWrapper (820 wide, 8 inset). */
export function RowFrame({ gapBelow, highlight, children }: { gapBelow: number; /** Background of the current find match, which scrolls into view. */ highlight?: string; children: ReactNode }) {
  const ref = useRef<View>(null);
  useEffect(() => {
    if (highlight) scrollIntoView(ref.current);
  }, [highlight]);
  return (
    <View ref={ref} style={{ width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center", paddingHorizontal: 8, marginBottom: gapBelow, ...(highlight ? { backgroundColor: highlight, borderRadius: 8 } : {}) }}>
      {children}
    </View>
  );
}

export function RowContent({ row, context, compactBottom }: { row: StreamRow; context: RowContext; compactBottom: boolean }) {
  const { colors } = context;
  switch (row.kind) {
    case "user":
      return <UserMessage colors={colors} compact={context.compact} text={row.text} cardReply={row.cardReply} timestamp={row.timestamp} attachments={context.attachmentsFor(row)} actions={<MessageActions row={row} context={context} />} />;
    case "assistant":
      return <AssistantMessage colors={colors} text={row.text} phase={row.phase} compactBottom={compactBottom} actions={row.phase === "complete" ? <MessageActions row={row} context={context} /> : null} />;
    case "thought":
      return <ThoughtRow colors={colors} compact={context.compact} text={row.text} loading={row.loading} />;
    case "tool": {
      const proposalId = proposalIdOf(row);
      if (proposalId) return <ProposalCard colors={colors} compact={context.compact} proposalId={proposalId} />;
      const signIns = appSignIns(row);
      if (signIns.length) return <>{signIns.map((signIn) => <ConnectCard key={signIn.url} colors={colors} signIn={signIn} since={row.timestamp} agentId={context.agentId} botId={context.botId} />)}</>;
      return <ToolCallRow colors={colors} compact={context.compact} cwd={context.cwd} name={row.name} status={row.status} error={row.error} detail={row.detail} metadata={row.metadata} />;
    }
    case "speak":
      return <SpeakMessage colors={colors} text={row.text} />;
    case "tool-group":
      return <ToolActivityGroup row={row} context={context} />;
    case "todo":
      return <TodoListCard colors={colors} items={row.items} activity={row.activity} />;
    case "notification":
      return <Notification colors={colors} level={row.level} message={row.message} />;
    case "compaction":
      return <CompactionMarker colors={colors} status={row.status} trigger={row.trigger} preTokens={row.preTokens} />;
    case "routine-run":
      return <RoutineRunCard colors={colors} card={row.card} onOpenChat={context.openChat} />;
    case "interaction":
      return <InteractionCard colors={colors} compact={context.compact} initial={row.card} onUseDraft={context.useDraft} />;
    case "handoff":
      return <HandoffCard colors={colors} compact={context.compact} card={row.card} onOpenChat={context.openBotChat} />;
    case "plugin-item":
      return <PluginItemCard card={row.card} onOpenInPaseo={context.openInPaseo} />;
    case "genui":
      return <GenuiBlock row={row} theme={context.theme} compact={context.compact} platform={context.platform} agentId={context.agentId} send={context.sendToAgent ?? noopSend} playAudio={context.playAudio ?? null} />;
  }
}

function MessageActions({ row, context }: { row: Extract<StreamRow, { kind: "user" | "assistant" }>; context: RowContext }) {
  const t = useStrings(chatStrings);
  const saved = context.bookmarkedRows?.has(row.key) ?? false;
  return <>
    {context.quoteMessage && row.text.trim() ? <MessageAction colors={context.colors} icon="Reply" label={t("rows.quote")} onPress={() => context.quoteMessage?.(row)} /> : null}
    {context.forkMessage ? <MessageAction colors={context.colors} icon="GitFork" label={t("rows.fork")} onPress={() => context.forkMessage?.(row)} /> : null}
    {context.bookmarkMessage ? <MessageAction colors={context.colors} icon={saved ? "BookmarkCheck" : "Bookmark"} label={saved ? t("rows.removeBookmark") : t("rows.saveMessage")} active={saved} onPress={() => context.bookmarkMessage?.(row, !saved)} /> : null}
  </>;
}

// ---------------------------------------------------------------- user


const UserMessage = memo(function UserMessage({ colors, compact, text, cardReply, timestamp, attachments, actions }: { colors: Colors; compact: boolean; text: string; cardReply?: string; timestamp: number; attachments: ComposerAttachment[]; actions?: ReactNode }) {
  const t = useStrings(chatStrings);
  const [hovered, setHovered] = useState(false);
  const [lightbox, setLightbox] = useState<ImageAttachment | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const hasText = text.trim().length > 0;
  const images = attachments.filter((attachment): attachment is ImageAttachment => attachment.kind === "image");
  const files = attachments.filter((attachment) => attachment.kind !== "image");
  const showTrailing = compact || !isWeb || hovered;
  const getText = useCallback(() => text, [text]);
  return (
    <View style={{ flexDirection: "row", justifyContent: "flex-end", ...(isWeb ? ({ userSelect: "text" } as object) : {}) }}>
      {/* On web a Pressable tracks hover for the timestamp row; phones always show it. */}
      <HoverArea onHover={setHovered} style={{ alignItems: "flex-end", maxWidth: "100%", cursor: "auto" }}>
        <View
          style={{
            backgroundColor: nativeTokens(colors).surface3,
            borderRadius: 16,
            borderTopRightRadius: 2,
            paddingHorizontal: 16,
            paddingVertical: 16,
            minWidth: 0,
            flexShrink: 1,
          }}
        >
          {images.length > 0 ? (
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", marginBottom: hasText || files.length > 0 ? 8 : 0 }}>
              {images.map((image) => (
                <Pressable key={image.id} accessibilityRole="button" accessibilityLabel={t("rows.openImage")} onPress={() => setLightbox(image)}>
                  <AttachmentPill colors={colors} attachment={image} />
                </Pressable>
              ))}
            </View>
          ) : null}
          {files.length > 0 ? (
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", marginBottom: hasText ? 8 : 0 }}>
              {files.map((file) => (
                <AttachmentPill key={file.id} colors={colors} attachment={file} />
              ))}
            </View>
          ) : null}
          {hasText ? (
            <Text selectable style={{ color: colors.foreground, fontSize: content(), lineHeight: contentLine(), ...(isWeb ? ({ overflowWrap: "anywhere" } as object) : {}) }}>
              {cardReply && !showOriginal ? cardReply : text}
            </Text>
          ) : null}
          {cardReply ? <Pressable accessibilityRole="button" accessibilityLabel={showOriginal ? t("rows.showReadable") : t("rows.showOriginal")} accessibilityState={{ expanded: showOriginal }} aria-expanded={showOriginal} onPress={() => setShowOriginal((value) => !value)} style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, paddingTop: 12, minHeight: 36 }}><Icon name={showOriginal ? "ChevronUp" : "Code"} size={13} color={colors.foregroundMuted} /><Text style={{ color: colors.foregroundMuted, fontSize: ui(12) }}>{showOriginal ? t("rows.showReadable") : t("rows.showOriginal")}</Text></Pressable> : null}
        </View>
        {hasText || actions ? (
          <View pointerEvents={showTrailing ? "auto" : "none"} style={{ alignSelf: "flex-end", flexDirection: "row", alignItems: "center", height: 24, gap: 8, marginTop: 8, opacity: showTrailing ? 1 : 0 }}>
            <Text style={{ color: colors.foregroundMuted, fontSize: METADATA_SIZE }}>{formatMessageTimestamp(new Date(timestamp))}</Text>
            {hasText ? <CopyButton colors={colors} getContent={getText} label={t("rows.copyMessage")} style={{ alignSelf: "center", marginRight: -4 }} /> : null}
            {actions}
          </View>
        ) : null}
      </HoverArea>
      {lightbox ? <Lightbox colors={colors} image={lightbox} onClose={() => setLightbox(null)} /> : null}
    </View>
  );
});

function HoverArea({ onHover, style, children }: { onHover(hovered: boolean): void; style: object; children: ReactNode }) {
  if (!isWeb) return <View style={style}>{children}</View>;
  return (
    <Pressable onHoverIn={() => onHover(true)} onHoverOut={() => onHover(false)} onFocus={() => onHover(true)} onBlur={() => onHover(false)} style={style}>
      {children}
    </Pressable>
  );
}

/** Paseo's AttachmentLightbox, as the SDK's sheet: the image at its own aspect ratio. */
function Lightbox({ colors, image, onClose }: { colors: Colors; image: ImageAttachment; onClose(): void }) {
  const uri = `data:${image.mimeType};base64,${image.data}`;
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    Image.getSize(
      uri,
      (width, height) => height > 0 && setRatio(width / height),
      () => setRatio(null),
    );
  }, [uri]);
  return (
    <Modal title={image.name} open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content contentContainerStyle={{ padding: 0, gap: 0 }}>
        <View style={{ backgroundColor: colors.surface0, alignItems: "center", justifyContent: "center" }}>
          <Image accessibilityLabel={image.name} source={{ uri }} resizeMode="contain" style={ratio ? { width: "100%", aspectRatio: ratio, maxHeight: 720 } : { width: "100%", height: 360 }} />
        </View>
      </Modal.Content>
    </Modal>
  );
}

// ---------------------------------------------------------------- assistant

const AssistantMessage = memo(function AssistantMessage({ colors, text, phase, compactBottom, actions }: { colors: Colors; text: string; phase: "streaming" | "complete"; compactBottom: boolean; actions?: ReactNode }) {
  const t = useStrings(chatStrings);
  const capped = useMemo(() => capMessageForRender(text), [text]);
  const revealed = useRevealedText(capped.text, phase, 90);
  const { stable, active } = useMemo(
    () => (phase === "streaming" ? splitStreamingMarkdown(revealed) : { stable: "", active: "" }),
    [phase, revealed],
  );
  const bytes = useMemo(() => (capped.capped && phase === "complete" ? utf8ByteLength(text) : null), [capped.capped, phase, text]);
  return (
    <View style={{ paddingTop: 12, paddingBottom: compactBottom ? 0 : 12, ...(isWeb ? ({ userSelect: "text" } as object) : {}) }}>
      {phase === "complete" ? (
        <Markdown colors={colors} text={capped.text} streaming={false} />
      ) : (
        <>
          {stable ? <Markdown colors={colors} text={stable} streaming={false} /> : null}
          {active ? <Markdown colors={colors} text={active} streaming /> : null}
        </>
      )}
      {bytes !== null ? <Text style={{ marginTop: 12, fontSize: ui(14), fontStyle: "italic", color: colors.foregroundMuted }}>{t("rows.capped", { bytes })}</Text> : null}
      {actions ? <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 6 }}>{actions}</View> : null}
    </View>
  );
});

const SpeakMessage = memo(function SpeakMessage({ colors, text }: { colors: Colors; text: string }) {
  const t = useStrings(chatStrings);
  return (
    <View style={{ paddingVertical: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <Icon name="MicVocal" size={12} color={colors.foregroundMuted} />
        <Text style={{ fontSize: ui(14), color: colors.foregroundMuted }}>{t("rows.spoke")}</Text>
      </View>
      <Text selectable style={{ fontSize: content(), lineHeight: Math.round(content() * 1.4), color: colors.foreground }}>
        {text}
      </Text>
    </View>
  );
});

// ---------------------------------------------------------------- tool calls

interface ToolCallRowProps {
  colors: Colors;
  compact: boolean;
  cwd?: string;
  name: string;
  status: ToolCallStatus;
  error: unknown;
  detail: ToolCallDetail;
  metadata?: Record<string, unknown>;
  maxDetailHeight?: number;
}

/** Paseo's ToolCall: an expandable badge inline on desktop, a sheet on phones, a plan card for plans. */
const ToolCallRow = memo(function ToolCallRow({ colors, compact, cwd, name, status, error, detail, metadata, maxDetailHeight = 400 }: ToolCallRowProps) {
  const [expanded, setExpanded] = useState(false);
  const [sheet, setSheet] = useState(false);
  const sources = useMemo(() => status === "completed" ? extractToolSources(detail, name) : [], [detail, name, status]);
  const presentation = useMemo(() => buildToolCallPresentation({ name, status, error: error ?? null, detail, metadata, cwd }), [name, status, error, detail, metadata, cwd]);
  const toggle = useCallback(() => (compact ? setSheet(true) : setExpanded((value) => !value)), [compact]);
  const renderDetails = useCallback(
    () => <ToolCallDetailsContent colors={colors} toolName={name} detail={detail} errorText={presentation.errorText} maxHeight={maxDetailHeight} showLoadingSkeleton={presentation.isLoadingDetails} />,
    [colors, name, detail, presentation.errorText, presentation.isLoadingDetails, maxDetailHeight],
  );

  if (presentation.isPlan && detail.type === "plan") return <PlanCard colors={colors} text={detail.text} outcome={presentation.planOutcome} />;

  return (
    <>
      <ExpandableBadge
        colors={colors}
        label={presentation.displayName}
        secondaryLabel={presentation.summary}
        icon={presentation.icon}
        isExpanded={!compact && expanded}
        onToggle={presentation.canOpenDetails ? toggle : undefined}
        renderDetails={presentation.canOpenDetails && !compact ? renderDetails : undefined}
        isLoading={status === "running"}
        isError={status === "failed"}
      />
      {sources.length ? <SourceCards colors={colors} sources={sources} /> : null}
      {sheet ? (
        <Modal title={presentation.displayName} icon={<Icon name={presentation.icon} size={20} color={colors.foreground} />} open onOpenChange={(open) => !open && setSheet(false)}>
          <Modal.Content style={{ backgroundColor: colors.surface2 }} contentContainerStyle={{ padding: 0, gap: 0, flexGrow: 1 }}>
            <ToolCallDetailsContent colors={colors} toolName={name} detail={detail} errorText={presentation.errorText} fillAvailableHeight showLoadingSkeleton={presentation.isLoadingDetails} />
          </Modal.Content>
        </Modal>
      ) : null}
    </>
  );
});

const ToolActivityGroup = memo(function ToolActivityGroup({ row, context }: { row: Extract<StreamRow, { kind: "tool-group" }>; context: RowContext }) {
  const t = useStrings(chatStrings);
  const [expanded, setExpanded] = useState(false);
  const { colors } = context;
  const labels = [...new Set(row.tools.map((tool) => buildToolCallPresentation({ ...tool, cwd: context.cwd }).displayName))].slice(0, 3);
  return (
    <View style={{ paddingVertical: 4, gap: expanded ? 6 : 0 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("rows.completedStepsLabel", { number: row.tools.length, labels: labels.join(", ") })} accessibilityState={{ expanded }} onPress={() => setExpanded((value) => !value)} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36 }}>
        <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={14} color={colors.foregroundMuted} />
        <Icon name="ListChecks" size={15} color={colors.foregroundMuted} />
        <Text style={{ fontSize: ui(13), color: colors.foregroundMuted }}>{t("rows.completedSteps", { number: row.tools.length })}</Text>
        <Text numberOfLines={1} style={{ flex: 1, fontSize: ui(12), color: colors.foregroundMuted }}>{labels.join(" · ")}</Text>
      </Pressable>
      {expanded ? <View style={{ marginLeft: 7, paddingLeft: 16, borderLeftWidth: 1, borderLeftColor: colors.border }}>{row.tools.map((tool) => <RowContent key={tool.key} row={tool} context={context} compactBottom={false} />)}</View> : null}
    </View>
  );
});

/** Reasoning renders as Paseo's "Thinking" tool call. */
const ThoughtRow = memo(function ThoughtRow({ colors, compact, text, loading }: { colors: Colors; compact: boolean; text: string; loading: boolean }) {
  const detail = useMemo<ToolCallDetail>(() => ({ type: "unknown", input: text, output: null }), [text]);
  return <ToolCallRow colors={colors} compact={compact} name="thinking" status={loading ? "running" : "completed"} error={null} detail={detail} />;
});

// ---------------------------------------------------------------- tasks

const ACTIVITY_ICONS: Record<TaskActivity["type"], string> = { created: "SquareCheck", added: "Plus", started: "CircleDot", completed: "Check" };
const ACTIVITY_LABELS = { added: "rows.taskAdded", started: "rows.taskStarted", completed: "rows.taskCompleted" } as const;

/** Paseo's TodoListCard: one badge per change to the task list, expanding to the list. */
const TodoListCard = memo(function TodoListCard({ colors, items, activity }: { colors: Colors; items: TaskEntry[]; activity: TaskActivity }) {
  const t = useStrings(chatStrings);
  const [expanded, setExpanded] = useState(false);
  const label = activity.type === "created" ? t("rows.createdTasks", { number: activity.count }) : t(ACTIVITY_LABELS[activity.type]);
  const secondary = activity.type === "created" ? undefined : activity.task;
  const renderDetails = useCallback(
    () => (
      <View style={{ padding: 8 }}>
        <View style={{ gap: 4 }}>
          {items.length === 0 ? (
            <Text style={{ color: colors.foregroundMuted, fontSize: ui(14) }}>{t("rows.noTasks")}</Text>
          ) : (
            items.map((task, index) => <TaskListRow key={task.id ?? `${index}:${task.text}`} colors={colors} task={task} />)
          )}
        </View>
      </View>
    ),
    [colors, items, t],
  );
  return <ExpandableBadge colors={colors} label={label} secondaryLabel={secondary} icon={ACTIVITY_ICONS[activity.type]} isExpanded={expanded} onToggle={() => setExpanded((value) => !value)} renderDetails={renderDetails} />;
});

/** Paseo's TaskListRow: Circle / CircleDot / CircleCheck 16, finished tasks struck through. */
function TaskListRow({ colors, task }: { colors: Colors; task: TaskEntry }) {
  const tokens = nativeTokens(colors);
  const completed = task.completed || task.status === "completed";
  const running = !completed && task.status === "in_progress";
  const text = running && task.activeForm ? task.activeForm : task.text;
  return (
    <View accessibilityLabel={text} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Icon name={completed ? "CircleCheck" : running ? "CircleDot" : "Circle"} size={16} color={running ? tokens.statusDotRunning : tokens.foregroundExtraMuted} />
      <Text
        numberOfLines={1}
        style={{
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
          fontSize: ui(14),
          color: completed ? tokens.foregroundExtraMuted : running ? colors.foreground : colors.foregroundMuted,
          ...(completed ? { textDecorationLine: "line-through" as const } : {}),
        }}
      >
        {text}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------- notices

const NOTIFICATION_STYLES = {
  info: { background: "rgba(147, 197, 253, 0.1)", icon: "Info", tint: "#93c5fd" },
  warning: { background: "rgba(245, 158, 11, 0.1)", icon: "TriangleAlert", tint: "#f59e0b" },
  error: { background: "rgba(239, 68, 68, 0.1)", icon: "CircleX", tint: "" },
} as const;

const Notification = memo(function Notification({ colors, level, message }: { colors: Colors; level: "info" | "warning" | "error"; message: string }) {
  const style = NOTIFICATION_STYLES[level];
  return (
    <View style={{ borderRadius: 6, overflow: "hidden", backgroundColor: style.background }}>
      <View style={{ paddingHorizontal: 12, paddingVertical: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <View style={{ flexShrink: 0, height: 20, justifyContent: "center" }}>
            <Icon name={style.icon} size={16} color={style.tint || colors.statusDanger} />
          </View>
          <View style={{ flex: 1 }}>
            <Text selectable style={{ color: colors.foreground, fontSize: ui(14), lineHeight: 20 }}>
              {message}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
});

function compactionLabel(t: ReturnType<typeof useStrings<typeof chatStrings.resources.en>>, status: "loading" | "completed", trigger?: "auto" | "manual", preTokens?: number): string {
  if (status === "loading") return t("rows.compacting");
  if (trigger === "auto") return t("rows.compactedAuto");
  if (trigger === "manual") return t("rows.compactedManual");
  if (preTokens) return t("rows.compactedTokens", { tokens: Math.round(preTokens / 1000) });
  return t("rows.compacted");
}

const CompactionMarker = memo(function CompactionMarker({ colors, status, trigger, preTokens }: { colors: Colors; status: "loading" | "completed"; trigger?: "auto" | "manual"; preTokens?: number }) {
  const t = useStrings(chatStrings);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: 16, gap: 8 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {status === "loading" ? <Spinner color="#a1a1aa" /> : <Icon name="Scissors" size={12} color="#a1a1aa" />}
        <Text style={{ fontSize: METADATA_SIZE, color: colors.foregroundMuted }}>{compactionLabel(t, status, trigger, preTokens)}</Text>
      </View>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
    </View>
  );
});

// ---------------------------------------------------------------- turn footer

/** agent-stream/turn-footer.tsx TurnFooterRow + slot: 13 below the turn, 24 high, 32 below. */
function TurnFooterRow({ children, marginTop = 13, paddingBottom = 32 }: { children: ReactNode; marginTop?: number; paddingBottom?: number }) {
  return (
    <View style={{ width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center", paddingHorizontal: 8, marginTop }}>
      <View style={{ flexDirection: "row", alignItems: "center", alignSelf: "flex-start", minHeight: 24, paddingBottom }}>{children}</View>
    </View>
  );
}

/** Paseo's AssistantTurnFooter: copy, then "Worked for 2m 12s", swapping to the end time on hover or tap. */
export const CompletedTurnFooter = memo(function CompletedTurnFooter({ colors, footer, voice, tightBottom = false }: { colors: Colors; footer: TurnFooterInfo; voice?: string | null; tightBottom?: boolean }) {
  const t = useStrings(chatStrings);
  const [hovered, setHovered] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const durationLabel = footer.durationMs !== null ? t("rows.workedFor", { duration: formatDuration(footer.durationMs) }) : "";
  const timestampLabel = footer.completedAt !== null ? formatMessageTimestamp(new Date(footer.completedAt)) : "";
  const primary = durationLabel || timestampLabel;
  const canSwap = Boolean(durationLabel && timestampLabel);
  const showTimestamp = canSwap && (isWeb ? hovered : revealed);
  const getContent = useCallback(() => footer.copy, [footer.copy]);
  const press = () => {
    if (isWeb || !canSwap) return;
    if (timer.current) clearTimeout(timer.current);
    setRevealed((value) => !value);
    timer.current = setTimeout(() => {
      setRevealed(false);
      timer.current = null;
    }, TIMESTAMP_REVEAL_MS);
  };
  const labelStyle = { color: colors.foregroundMuted, fontSize: METADATA_SIZE };
  return (
    <TurnFooterRow paddingBottom={tightBottom ? 6 : 32}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <CopyButton colors={colors} getContent={getContent} style={{ alignSelf: "center", marginLeft: -4 }} />
        {canSpeak && voice !== undefined && footer.copy ? <SpeakButton colors={colors} text={footer.copy} voice={voice} /> : null}
        {primary ? (
          <Pressable
            onPress={press}
            onHoverIn={() => setHovered(true)}
            onHoverOut={() => setHovered(false)}
            accessibilityRole={canSwap ? "button" : undefined}
            accessibilityLabel={canSwap ? t("rows.workedEnded", { worked: durationLabel, time: timestampLabel }) : primary}
          >
            <View style={{ position: "relative" }}>
              {/* Sizer keeps the width stable while the labels swap. */}
              <Text aria-hidden style={[labelStyle, { opacity: 0 }]}>
                {primary.length >= timestampLabel.length ? primary : timestampLabel}
              </Text>
              <Text style={[labelStyle, { position: "absolute", top: 0, left: 0 }]}>{showTimestamp ? timestampLabel : primary}</Text>
            </View>
          </Pressable>
        ) : null}
      </View>
    </TurnFooterRow>
  );
});

/** turn-footer.tsx WorkingIndicator: a 14pt loader and the live elapsed time of the running turn. */
export function WorkingIndicator({ colors, startedAt }: { colors: Colors; startedAt: string | null | undefined }) {
  const started = startedAt ? Date.parse(startedAt) : NaN;
  return (
    <TurnFooterRow>
      <View style={{ height: 24, flexDirection: "row", alignItems: "center", justifyContent: "flex-start", gap: 12 }}>
        <View style={{ marginLeft: -2 }}>
          <Spinner color={colors.foreground} size={14} />
        </View>
        {Number.isFinite(started) ? <LiveElapsed colors={colors} startedAt={started} /> : null}
      </View>
    </TurnFooterRow>
  );
}

/** Shown after a turn ends while the agent is waiting on delegated subagents or background work. */
export function WaitingIndicator({ colors, compactTop = false }: { colors: Colors; compactTop?: boolean }) {
  const t = useStrings(chatStrings);
  const tokens = nativeTokens(colors);
  return (
    <TurnFooterRow marginTop={compactTop ? 0 : 13}>
      <View style={{ height: 24, flexDirection: "row", alignItems: "center", justifyContent: "flex-start", gap: 8 }}>
        <StatusWaitingRing color={tokens.statusDotRunning} />
        <Text style={{ color: colors.foregroundMuted, fontSize: METADATA_SIZE }}>{t("stream.waitingOnAgents")}</Text>
      </View>
    </TurnFooterRow>
  );
}

function LiveElapsed({ colors, startedAt }: { colors: Colors; startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const handle = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(handle);
  }, [startedAt]);
  return <Text style={{ color: colors.foregroundMuted, fontSize: METADATA_SIZE, fontVariant: ["tabular-nums"] }}>{formatDuration(Math.max(0, now - startedAt))}</Text>;
}
