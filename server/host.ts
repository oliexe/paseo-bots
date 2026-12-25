import type { PaseoApi } from "./paseo";
import type { PluginSettings } from "@getpaseo/plugin/server";
import { BOT_LABEL, EMPTY_LIBRARY, type Bot, type BotSettingsValues, type botSettings, type Library } from "../shared/bot";
import { isBotWorkspace, isNotBotChat, ROUTINE_LABEL } from "../shared/chat";
import type { HandoffNotifications } from "./handoff-notifications";
import type { RoutineService } from "./routine-service";

// What every server feature needs: the saved settings (read-only on the
// server), and the plugin's Paseo API. Newer Paseo daemons hand the plugin a
// durable `server.paseo`; Bots pins that and ignores the caller-scoped
// `context.paseo` of RPCs, which stops working once its handler returns.
// Older daemons only hand the API out inside RPC handlers and lifecycle hooks:
// a server-owned SDK connection supplies the initial API when no app is open,
// and the plugin session takes over on first use.

type Listener = (paseo: PaseoApi) => void;

export class BotsHost {
  private api: PaseoApi | null = null;
  private readonly listeners = new Set<Listener>();
  private borrowed = false;
  private pinned = false;
  bootstrapError: string | null = null;
  private routineService: RoutineService | null = null;
  private handoffNotifications: HandoffNotifications | null = null;

  constructor(readonly settings: PluginSettings<typeof botSettings.schema>) {}

  attachRoutines(service: RoutineService): () => void {
    this.routineService = service;
    return () => { if (this.routineService === service) this.routineService = null; };
  }

  attachHandoffs(notifications: HandoffNotifications): () => void {
    this.handoffNotifications = notifications;
    return () => { if (this.handoffNotifications === notifications) this.handoffNotifications = null; };
  }

  get handoffs(): HandoffNotifications | null {
    return this.handoffNotifications;
  }

  requireRoutines(): RoutineService {
    if (!this.routineService) throw new Error("The routine scheduler is not available. Reopen the Bots plugin and try again.");
    return this.routineService;
  }

  /** Uses the plugin's durable API for good; later attach() calls are ignored. */
  pin(paseo: PaseoApi): void {
    this.attach(paseo);
    this.pinned = true;
  }

  attach(paseo: PaseoApi, fallback = false): void {
    if (this.pinned) return;
    if (fallback && this.borrowed) return;
    this.borrowed ||= !fallback;
    this.bootstrapError = null;
    if (this.api === paseo) return;
    this.api = paseo;
    for (const listener of this.listeners) listener(paseo);
  }

  onAttach(listener: Listener): () => void {
    this.listeners.add(listener);
    if (this.api) listener(this.api);
    return () => { this.listeners.delete(listener); };
  }

  get hasPluginApi(): boolean { return this.borrowed; }

  get paseo(): PaseoApi | null {
    return this.api;
  }

  /** The Paseo API, or an error a tool can show the agent. */
  requirePaseo(): PaseoApi {
    if (!this.api) throw new Error(this.bootstrapError ?? "Paseo is still connecting. Try again shortly.");
    return this.api;
  }

  async values(): Promise<BotSettingsValues | null> {
    const state = await this.settings.read();
    return state.status === "ready" ? state.values : null;
  }

  async library(): Promise<Library> {
    return (await this.values())?.library ?? EMPTY_LIBRARY;
  }

  async bots(): Promise<Bot[]> {
    return (await this.values())?.bots ?? [];
  }

  async bot(botId: string): Promise<Bot | null> {
    return (await this.bots()).find((bot) => bot.id === botId) ?? null;
  }

  private readonly chatBots = new Map<string, string | null>();

  /** A bot chat's bot, its current title (Paseo names chats after their first message), routine and labels; null for other agents. */
  async chatOf(agentId: string): Promise<{ botId: string; title: string | null; routineId: string | null; labels: Record<string, string> } | null> {
    if (this.chatBots.get(agentId) === null) return null;
    const snapshot = await this.paseo?.agents.ref(agentId).refresh().catch(() => null);
    if (!snapshot) return null;
    const labels = snapshot.agent.labels ?? {};
    const botId = await this.botIdForAgent(snapshot.agent);
    if (this.chatBots.size > 500) this.chatBots.clear();
    this.chatBots.set(agentId, botId);
    return botId ? { botId, title: snapshot.agent.title ?? null, routineId: labels[ROUTINE_LABEL] ?? null, labels } : null;
  }

  /**
   * The bot an agent snapshot belongs to: its bot label first (as the chat list
   * does), else its bot's dedicated workspace for ordinary, unlabeled chats.
   */
  async botIdForAgent(
    agent: { internal?: boolean; labels?: Record<string, string>; workspaceId?: string | null },
    paseo: PaseoApi | null = this.paseo,
  ): Promise<string | null> {
    const labeled = agent.labels?.[BOT_LABEL];
    if (labeled) return labeled;
    if (agent.internal || isNotBotChat(agent.labels)) return null;
    return this.botIdFromWorkspace(agent, paseo);
  }

  /** Falls back to the workspace when a chat was started directly inside a bot's dedicated workspace in Paseo. */
  private async botIdFromWorkspace(
    agent: { workspaceId?: string | null },
    paseo: PaseoApi | null = this.paseo,
  ): Promise<string | null> {
    if (!agent.workspaceId || !paseo?.workspaces?.ref) return null;
    const workspace = await paseo.workspaces.ref(agent.workspaceId).refresh().catch(() => null);
    if (!workspace) return null;
    const bots = await this.bots();
    return bots.find((bot) => isBotWorkspace(workspace, bot))?.id ?? null;
  }

  /** The bot a chat belongs to, from its label or dedicated workspace; null for other agents. */
  async botIdOf(agentId: string): Promise<string | null> {
    const known = this.chatBots.get(agentId);
    return known !== undefined ? known : ((await this.chatOf(agentId))?.botId ?? null);
  }
}
