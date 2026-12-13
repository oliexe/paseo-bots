import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { botProblems, type Bot, type BotGroup, type HistoryEntry, type Library } from "../../shared/bot";
import { useBotHost, type LocalHost } from "../data";
import { nativeTokens, useHover } from "../native";
import { ui } from "../typography";
import { GROUPED_PAGE, GroupedRow, GroupedSection } from "../ui/NativeList";
import { AccessSection, ModelSection, PermissionsSection } from "./AgentSections";
import { ChatsSection } from "./ChatsSection";
import { Alert, SearchField, useCompact } from "./controls";
import { IdentitySection } from "./IdentitySection";
import { MemorySection, PlaybooksSection, SkillsSection, SoulSection } from "./KnowledgeSections";
import { HistorySection, OverviewSection, UsageSection } from "./OverviewSections";
import { RoutinesSection } from "./RoutinesSection";
import { tooltip } from "../ui/Tooltip";
import { tr, useStrings } from "../i18n";
import { panelStrings } from "../i18n/panel";

type Colors = PluginTheme["colors"];

export type SectionId = "overview" | "identity" | "soul" | "skills" | "playbooks" | "memory" | "routines" | "access" | "model" | "permissions" | "chats" | "history" | "usage";

type RowKey = keyof (typeof panelStrings)["resources"]["en"]["panel"]["rows"];

interface SectionEntry {
  id: SectionId;
  icon: string;
  /** Setting names inside the section (keys under panel.rows); search matches and lists them. */
  rows: RowKey[];
  /** English search words, kept in every language on top of the shown titles. */
  keywords: string;
  /** Browsing rather than settings: opens as a modal instead of a page. */
  modal?: boolean;
}

// OpenMausBot's order (bot-settings/sections.ts), minus sections Paseo has no equivalent for,
// grouped like Paseo's settings sidebar.
const GROUPS: { id: keyof (typeof panelStrings)["resources"]["en"]["panel"]["groups"]; sections: SectionEntry[] }[] = [
  {
    id: "bot",
    sections: [
      { id: "overview", icon: "LayoutDashboard", rows: ["setUpWithBot", "systemPrompt"], keywords: "summary setup prompt preview tokens" },
      { id: "identity", icon: "IdCard", rows: ["avatar", "colour", "shape", "imageUrl", "name", "title", "blurb", "voice", "readRepliesAloud"], keywords: "description picture color face upload generate speech speak tts" },
      { id: "soul", icon: "ScrollText", rows: ["standingInstructions"], keywords: "system prompt soul behaviour behavior" },
      { id: "chats", icon: "MessagesSquare", rows: ["notifyMe", "chatWorkspace", "showInSidebar"], keywords: "notification notify alert desktop push workspace visible background dashboard observatory sidebar pin" },
    ],
  },
  {
    id: "knowledge",
    sections: [
      { id: "skills", icon: "Puzzle", rows: ["librarySkills"], keywords: "skill github SKILL.md library" },
      { id: "playbooks", icon: "BookOpenCheck", rows: ["newPlaybook", "triggerWords", "steps"], keywords: "playbook process guidance triggers steps procedure" },
      { id: "memory", icon: "Brain", rows: ["memoryFile", "topicFiles", "changes", "dailyLog", "newTopicFile"], keywords: "memory notes remember undo journal log" },
    ],
  },
  {
    id: "automation",
    sections: [{ id: "routines", icon: "CalendarClock", rows: ["newRoutine", "cadence", "runNow"], keywords: "schedule routine daily interval cron automation" }],
  },
  {
    id: "agent",
    sections: [
      { id: "access", icon: "KeyRound", rows: ["workingFolder", "paseoTools", "mcpServers", "connectedApps", "alwaysAllowed"], keywords: "folder directory path mcp tools apps composio gmail slack grants library" },
      { id: "model", icon: "Sparkles", rows: ["host", "agentProfile", "provider", "model", "thinking"], keywords: "effort reasoning" },
      { id: "permissions", icon: "Shield", rows: ["mode", "contactOtherBots", "allowedCommands"], keywords: "approval permissions ask auto bots contact delegate commands allowlist shell" },
    ],
  },
  {
    id: "activity",
    sections: [
      { id: "history", icon: "History", rows: ["earlierVersions"], keywords: "undo restore changes", modal: true },
      { id: "usage", icon: "ChartNoAxesColumn", rows: ["chats", "tokens", "cost"], keywords: "usage", modal: true },
    ],
  },
];

const SECTIONS = GROUPS.flatMap((group) => group.sections);

/** A section's title in the app language, or null for an unknown or modal section. */
export function botSectionTitle(id: string | undefined): string | null {
  const entry = SECTIONS.find((candidate) => candidate.id === id && !candidate.modal);
  return entry ? tr(panelStrings, `panel.sections.${entry.id}`) : null;
}

export interface PanelProps {
  colors: Colors;
  bot: Bot;
  localHost: LocalHost;
  history: HistoryEntry[];
  /** The shared skills and MCP servers the bot picks from. */
  library: Library;
  groups: readonly BotGroup[];
  onPatch(patch: Partial<Bot>): void;
  /** Saves pending edits now (routines run from the saved bot). */
  flush(): Promise<void>;
  onRestore(snapshot: Bot): void;
  onSetup(): void;
  /** Shows one of the bot's chats (a routine run). */
  onOpenChat(chatId: string): void;
  /** Whether the bot has a row in Paseo's own sidebar. */
  sidebarPinned?: boolean;
  onToggleSidebar?(): void;
}

interface BotPanelProps extends PanelProps {
  /** Open section (detail view), or null for the section list. */
  section: SectionId | null;
  onSection(section: SectionId | null): void;
  onClose(): void;
  /** The surface's compact layout; falls back to the window width. */
  compact?: boolean;
  /** The home indicator on phones. */
  bottomInset: number;
  hostHeader?: boolean;
}

/**
 * Bot settings as Paseo's list+detail (docs/design.md §9) in its compact form: a
 * section list, and a pushed detail page whose header carries a back arrow.
 */
export function BotPanel(props: BotPanelProps) {
  const { colors, bot, localHost, section, onSection, onClose, bottomInset } = props;
  const compact = useCompact(props.compact);
  const [query, setQuery] = useState("");
  const host = useBotHost(bot.hostId, localHost);
  const problems = botProblems(bot, host.isLocal);
  const open = section ? SECTIONS.find((entry) => entry.id === section && !entry.modal) : undefined;
  const [sheet, setSheet] = useState<SectionEntry | null>(null);
  const t = useStrings(panelStrings);
  const title = (entry: SectionEntry) => t(`panel.sections.${entry.id}`);
  const choose = (entry: SectionEntry) => (entry.modal ? setSheet(entry) : onSection(entry.id));

  if (open) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
        {props.hostHeader ? null : <PanelHeader colors={colors} compact={compact} title={title(open)} onBack={() => onSection(null)} onClose={onClose} />}
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingTop: 24, paddingBottom: 32 + bottomInset }}>
          {renderSection(open.id, props)}
        </ScrollView>
      </View>
    );
  }

  const needle = query.trim().toLowerCase();
  const matches = needle
    ? SECTIONS.flatMap((entry) => {
        const rows = entry.rows.map((row) => t(`panel.rows.${row}`)).filter((row) => row.toLowerCase().includes(needle));
        const hit = rows.length > 0 || `${title(entry)} ${entry.keywords}`.toLowerCase().includes(needle);
        return hit ? [{ entry, rows }] : [];
      })
    : [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      {props.hostHeader ? null : <PanelHeader colors={colors} compact={compact} title={bot.name || t("panel.untitledBot")} onClose={onClose} />}
      {compact ? (
        // Phones list the sections like Paseo's settings: grouped cards of 52pt rows.
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ ...GROUPED_PAGE, paddingBottom: 24 + bottomInset }}>
          <View style={{ gap: 8 }}>
            <SearchField colors={colors} value={query} onChangeText={setQuery} placeholder={t("panel.searchSettings")} />
            {problems.length > 0 ? <Alert colors={colors} variant="warning" title={t("panel.needsAttention")} description={problems} /> : null}
          </View>
          {needle ? (
            matches.length ? (
              <GroupedSection colors={colors}>
                {matches.map(({ entry, rows }) => (
                  <GroupedRow key={entry.id} colors={colors} icon={entry.icon} label={title(entry)} hint={rows.join(t("history.separator")) || undefined} chevron={!entry.modal} onPress={() => choose(entry)} />
                ))}
              </GroupedSection>
            ) : (
              <Text style={{ fontSize: ui(15), color: colors.foregroundMuted, textAlign: "center", paddingVertical: 32 }}>{t("panel.noMatch", { query: query.trim() })}</Text>
            )
          ) : (
            GROUPS.map((group) => (
              <GroupedSection key={group.id} colors={colors} label={t(`panel.groups.${group.id}`)}>
                {group.sections.map((entry) => (
                  <GroupedRow key={entry.id} colors={colors} icon={entry.icon} label={title(entry)} chevron={!entry.modal} onPress={() => choose(entry)} />
                ))}
              </GroupedSection>
            ))
          )}
        </ScrollView>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 + bottomInset }}>
          <View style={{ paddingHorizontal: 8, paddingTop: 8, gap: 8 }}>
            <SearchField colors={colors} value={query} onChangeText={setQuery} placeholder={t("panel.searchSettings")} />
            {problems.length > 0 ? <Alert colors={colors} variant="warning" title={t("panel.needsAttention")} description={problems} /> : null}
          </View>
          {needle ? (
            <View style={{ paddingVertical: 8, paddingHorizontal: 8, gap: 2 }}>
              {matches.map(({ entry, rows }) => (
                <SectionRow key={entry.id} colors={colors} compact={compact} entry={entry} label={title(entry)} hint={rows.join(t("history.separator"))} onPress={() => choose(entry)} />
              ))}
              {matches.length === 0 ? (
                <Text style={{ fontSize: ui(14), color: colors.foregroundMuted, textAlign: "center", paddingVertical: 32 }}>{t("panel.noMatch", { query: query.trim() })}</Text>
              ) : null}
            </View>
          ) : (
            GROUPS.map((group) => (
              <View key={group.id} style={{ paddingVertical: 8, paddingHorizontal: 8, gap: 2 }}>
                <Text style={{ fontSize: ui(14), color: nativeTokens(colors).foregroundExtraMuted, paddingHorizontal: 8, paddingVertical: 4 }}>{t(`panel.groups.${group.id}`)}</Text>
                {group.sections.map((entry) => (
                  <SectionRow key={entry.id} colors={colors} compact={compact} entry={entry} label={title(entry)} onPress={() => choose(entry)} />
                ))}
              </View>
            ))
          )}
        </ScrollView>
      )}
      {sheet ? (
        <Modal title={title(sheet)} open onOpenChange={(next) => !next && setSheet(null)}>
          <Modal.Content>{renderSection(sheet.id, props)}</Modal.Content>
        </Modal>
      ) : null}
    </View>
  );
}

function renderSection(id: SectionId, props: PanelProps): ReactNode {
  switch (id) {
    case "overview":
      return <OverviewSection {...props} />;
    case "identity":
      return <IdentitySection {...props} />;
    case "soul":
      return <SoulSection {...props} />;
    case "skills":
      return <SkillsSection {...props} />;
    case "playbooks":
      return <PlaybooksSection {...props} />;
    case "memory":
      return <MemorySection {...props} />;
    case "routines":
      return <RoutinesSection {...props} />;
    case "access":
      return <AccessSection {...props} />;
    case "model":
      return <ModelSection {...props} />;
    case "permissions":
      return <PermissionsSection {...props} />;
    case "chats":
      return <ChatsSection {...props} />;
    case "history":
      return <HistorySection {...props} />;
    case "usage":
      return <UsageSection {...props} />;
  }
}

/**
 * Paseo's settings sidebar item (settings-screen.tsx sidebarStyles.item: 28 min height, 4/8
 * padding, radius 8, 16pt icon, muted 14pt label, surfaceSidebarHover on hover) with a
 * drill-in chevron when the detail replaces the list. Touch-sized (36) on compact.
 */
function SectionRow({ colors, compact, entry, label, hint, onPress }: { colors: Colors; compact: boolean; entry: SectionEntry; label: string; hint?: string; onPress(): void }) {
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: compact ? 36 : 28,
        paddingVertical: 4,
        paddingHorizontal: 8,
        borderRadius: 8,
        backgroundColor: hovered || pressed ? colors.surface1 : "transparent",
      })}
    >
      <Icon name={entry.icon} size={16} color={hovered ? colors.foreground : colors.foregroundMuted} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: ui(14), color: hovered ? colors.foreground : colors.foregroundMuted }}>
          {label}
        </Text>
        {hint ? (
          <Text numberOfLines={1} style={{ fontSize: ui(12), color: colors.foregroundMuted }}>
            {hint}
          </Text>
        ) : null}
      </View>
      {entry.modal ? null : <Icon name="ChevronRight" size={14} color={colors.foregroundMuted} />}
    </Pressable>
  );
}

/**
 * One header row: the bot name on the list, a back arrow and the section title on a
 * detail page (BackHeader), and the close button. 36 high on desktop, 48 on compact;
 * the title is ScreenTitle (14pt, weight 300 desktop / 400 compact).
 */
function PanelHeader({ colors, compact, title, onBack, onClose }: { colors: Colors; compact: boolean; title: string; onBack?: () => void; onClose(): void }) {
  const t = useStrings(panelStrings);
  return (
    <View
      style={{
        height: compact ? 56 : 36,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingLeft: onBack ? 4 : compact ? 16 : 12,
        paddingRight: compact ? 8 : 4,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        backgroundColor: colors.surface0,
      }}
    >
      {onBack ? <HeaderButton colors={colors} compact={compact} icon="ArrowLeft" label={t("panel.backToSettings")} iconSize={20} onPress={onBack} /> : null}
      <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: ui(14), fontWeight: compact ? "400" : "300", color: colors.foreground }}>
        {title}
      </Text>
      <HeaderButton colors={colors} compact={compact} icon="X" label={t("panel.closeSettings")} iconSize={18} onPress={onClose} />
    </View>
  );
}

/** Header control: 34 box on desktop, 32 on compact; interactionHighlight on hover and press. */
function HeaderButton({ colors, compact, icon, label, iconSize, onPress }: { colors: Colors; compact: boolean; icon: string; label: string; iconSize: number; onPress(): void }) {
  const { hovered, hoverProps } = useHover();
  const box = compact ? 32 : 34;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...tooltip(label, "bottom")}
      hitSlop={8}
      onPress={onPress}
      {...hoverProps}
      style={({ pressed }) => ({
        width: box,
        height: box,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: hovered || pressed ? nativeTokens(colors).interactionHighlight : "transparent",
      })}
    >
      <Icon name={icon} size={iconSize} color={hovered ? colors.foreground : colors.foregroundMuted} />
    </Pressable>
  );
}
