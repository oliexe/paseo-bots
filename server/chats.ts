import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { BOT_LABEL, type Bot } from "../shared/bot";
import { isNotBotChat, startBotChat, type StartChatInput } from "../shared/chat";
import { chatCreateRpc, listBotsRpc } from "../shared/rpc";
import { newUuid } from "../shared/uuid";
import { ensureBotHome } from "./bot-home";
import type { BotsHost } from "./host";
import { systemPrompt } from "./prompt";
import type { Relay } from "./relay";

/**
 * Starts a chat for a bot on this host, the way the app does: its system
 * prompt, its folder, and the plugin's tools and connected apps. Omit prompt
 * to leave the chat idle and use firstMessage only for playbook selection.
 */
export async function startChat(
  host: BotsHost,
  relay: Relay,
  bot: Bot,
  input: Pick<StartChatInput, "prompt" | "title" | "labels" | "metadata" | "agentId" | "clientMessageId"> & { firstMessage?: string },
): Promise<string> {
  const paseo = host.requirePaseo();
  if (bot.hostId) throw new Error(`${bot.name} runs on another host, so its chats can't be started from here.`);
  const library = await host.library();
  const home = await ensureBotHome({ botId: bot.id });
  const { systemPrompt: system } = await systemPrompt({ bot, local: true, message: input.prompt ?? input.firstMessage }, library, paseo, await host.values());
  const agentId = input.agentId ?? newUuid();
  return startBotChat(paseo, {
    bot,
    library,
    agentId,
    plugin: { tools: await relay.mountTools(bot.id, agentId), apps: bot.apps.length ? await relay.mountApps(bot.id) : null },
    placement: bot.cwd ? { path: bot.cwd, projectRoot: null } : { path: home.path, projectRoot: home.root },
    prompt: input.prompt,
    systemPrompt: system,
    title: input.title,
    labels: input.labels,
    ...(input.metadata ? { metadata: input.metadata } : {}),
    ...(input.clientMessageId ? { clientMessageId: input.clientMessageId } : {}),
  });
}

export function registerChatRpcs(server: PluginServerContext, host: BotsHost, relay: Relay) {
  const available = (bot: Bot) => !bot.archived && !bot.hostId;
  server.handle(listBotsRpc, async () => ({
    bots: (await host.bots()).filter(available).map(({ id, name }) => ({ id, name })),
  }));

  type Chat = RpcOutput<typeof chatCreateRpc>;
  const pending = new Map<string, { botId: string; result: Promise<Chat> }>();

  async function open(bot: Bot, agentId: string, input: RpcInput<typeof chatCreateRpc>): Promise<Chat> {
    const agents = host.requirePaseo().agents;
    let agent = input.agentId ? (await agents.ref(agentId).refresh())?.agent : null;
    if (!agent) {
      await startChat(host, relay, bot, { agentId, title: input.title, firstMessage: input.firstMessage });
      agent = (await agents.ref(agentId).refresh())?.agent;
    }
    // A workspace match alone doesn't guarantee the agent was created with this bot's setup.
    if (!agent?.workspaceId || agent.archivedAt || agent.internal || isNotBotChat(agent.labels) || agent.labels?.[BOT_LABEL] !== bot.id) {
      throw new Error("The agent is not an active chat for this bot.");
    }
    return { agentId, workspaceId: agent.workspaceId };
  }

  server.handle(chatCreateRpc, async (input, context) => {
    host.attach(context.paseo);
    const bot = await host.bot(input.botId);
    if (!bot || !available(bot)) throw new Error("Bot unavailable on this host.");
    const agentId = input.agentId ?? newUuid();
    const existing = pending.get(agentId);
    if (existing) {
      if (existing.botId !== bot.id) throw new Error("The agent ID is in use by another bot.");
      return existing.result;
    }
    const result = open(bot, agentId, input);
    pending.set(agentId, { botId: bot.id, result });
    try {
      return await result;
    } finally {
      pending.delete(agentId);
    }
  });
}
