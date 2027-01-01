import type { PluginHookEvents, PluginServerContext } from "@getpaseo/plugin/server";
import type { Routine } from "../shared/bot";
import type { RoutineRun } from "../shared/rpc";
import { replyNotification } from "../shared/notify";
import { chatCapabilitiesRpc, chatConfigureRpc, chatRenameRpc, chatSeenRpc, chatSuggestTitleRpc, chatSwitchProviderRpc } from "../shared/rpc";
import type { EndedTurn } from "./activity";
import { suggestChatTitle } from "./chat-title";
import type { DaemonControl } from "./daemon-control";
import type { BotsHost } from "./host";

/** A chat the app reported as on screen counts as watched for this long without a refresh. */
const WATCHED_MS = 45_000;

type TurnEvent = Pick<PluginHookEvents["agent.turn.after"], "agent" | "outcome" | "turnId">;
type Notifier = Pick<PluginServerContext["notifications"], "send">;

/**
 * Chat actions Paseo's agent handle doesn't offer (rename, suggest a title, mark as seen), and the
 * notifications for bot replies that background workspaces don't get from Paseo.
 */
export class ChatControls {
  /** Chats on screen in a Bots surface, with when the app last said so. */
  private readonly watched = new Map<string, number>();

  constructor(
    private readonly host: BotsHost,
    private readonly daemon: Pick<DaemonControl, "rename" | "clearAttention" | "deleteAgent" | "configureAgent"> &
      Partial<Pick<DaemonControl, "supportsProviderSwitching" | "switchAgentProvider">>,
    private readonly notifier: Notifier | null,
    private readonly now: () => number = Date.now,
  ) {}

  register(server: Pick<PluginServerContext, "handle">): void {
    server.handle(chatRenameRpc, async ({ agentId, title }) => {
      if (!(await this.host.botIdOf(agentId))) throw new Error("Only bot chats can be renamed here.");
      await this.daemon.rename(agentId, title);
      return { ok: true };
    });
    server.handle(chatSuggestTitleRpc, async ({ agentId, override }, context) => ({
      title: await suggestChatTitle({ host: this.host, paseo: context.paseo, daemon: this.daemon, agentId, override }),
    }));
    server.handle(chatSeenRpc, ({ agentIds, visible }) => this.seen(agentIds, visible));
    server.handle(chatConfigureRpc, async ({ agentId, modelId, thinkingOptionId, modeId }) => {
      if (!(await this.host.botIdOf(agentId))) throw new Error("Only bot chats can be configured here.");
      await this.daemon.configureAgent(agentId, {
        ...(modelId !== undefined ? { modelId } : {}),
        ...(thinkingOptionId !== undefined ? { thinkingOptionId } : {}),
        ...(modeId !== undefined ? { modeId } : {}),
      });
      return { ok: true };
    });
    server.handle(chatCapabilitiesRpc, async () => ({
      providerSwitching: (await this.daemon.supportsProviderSwitching?.()) === true,
    }));
    server.handle(chatSwitchProviderRpc, async ({ agentId, ...input }) => {
      if (!(await this.host.botIdOf(agentId))) throw new Error("Only bot chats can switch providers here.");
      if (!this.daemon.switchAgentProvider) throw new Error("Provider switching is unavailable on this host.");
      const result = await this.daemon.switchAgentProvider(agentId, input);
      return { ok: true, ...(result.queued ? { queued: true } : {}) };
    });
  }

  async seen(agentIds: readonly string[], visible: boolean): Promise<{ cleared: number }> {
    const at = this.now();
    if (!visible) {
      for (const id of agentIds) this.watched.delete(id);
      return { cleared: 0 };
    }
    const chats: string[] = [];
    for (const id of agentIds) {
      if (!(await this.host.botIdOf(id))) continue;
      this.watched.set(id, at);
      chats.push(id);
    }
    if (this.watched.size > 200) for (const [id, seenAt] of this.watched) if (at - seenAt > WATCHED_MS) this.watched.delete(id);
    await this.daemon.clearAttention(chats);
    return { cleared: chats.length };
  }

  isWatched(agentId: string): boolean {
    const seenAt = this.watched.get(agentId);
    return seenAt !== undefined && this.now() - seenAt <= WATCHED_MS;
  }

  /** Startup failures and approval timeouts need a notice even when no failed turn hook fires. */
  async routineFailed(routine: Routine, run: RoutineRun): Promise<void> {
    if (!this.notifier || !run.error) return;
    const bot = (await this.host.bots()).find((item) => item.routines.some((entry) => entry.id === routine.id));
    if (!bot || bot.notify !== "all" || (run.agentId && this.isWatched(run.agentId))) return;
    await this.notifier.send({
      title: `${bot.name} · ${routine.name}`.slice(0, 160),
      body: run.error.slice(0, 280),
      key: `routine-failed:${run.id}`,
      open: { type: "screen", screenId: "bot-routines", params: { botId: bot.id } },
    });
  }

  /** After a bot chat's turn: clear the dot if someone is reading it, otherwise notify. */
  async turnEnded(event: TurnEvent, ended: EndedTurn | null): Promise<void> {
    if (!ended || ended.quiet) return;
    if (this.isWatched(event.agent.id)) {
      await this.daemon.clearAttention([event.agent.id]).catch(() => {});
      return;
    }
    if (!this.notifier) return;
    const bot = await this.host.bot(ended.botId);
    if (!bot) return;
    const notification = replyNotification({
      bot,
      chatId: event.agent.id,
      chatTitle: ended.title,
      routine: ended.routineId !== null,
      background: await this.inBackground(event.agent),
      outcome: ended.routineError ? "failed" : event.outcome.kind,
      reply: ended.reply,
      error: ended.routineError ?? (event.outcome.kind === "failed" ? event.outcome.error.message : null),
      turnId: event.turnId,
    });
    if (!notification) return;
    const result = await this.notifier.send(notification).catch((error: unknown) => ({ status: `failed: ${error instanceof Error ? error.message : String(error)}` }));
    console.log(`[paseo-bots] Reply notification for ${bot.name}: ${result.status}`);
  }

  /** Paseo notifies for agents in visible workspaces itself; only background ones need us. */
  private async inBackground(agent: TurnEvent["agent"]): Promise<boolean> {
    if (agent.background) return true;
    if (!agent.workspaceId) return true;
    const workspace = await this.host.paseo?.workspaces.ref(agent.workspaceId).refresh().catch(() => null);
    return workspace?.background ?? true;
  }
}
