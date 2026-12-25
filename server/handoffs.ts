import type { PluginServerContext } from "@getpaseo/plugin/server";
import { lastTurn } from "../shared/activity";
import { BOT_LABEL } from "../shared/bot";
import { ASKED_BY_LABEL, HANDOFF_CARD, HandoffCardSchema, handoffStatusRpc, type HandoffCard, type HandoffStatus } from "../shared/handoff";
import type { DaemonControl } from "./daemon-control";
import type { BotsHost } from "./host";
import type { PaseoApi } from "./paseo";
import { HandoffNotifications, clearReportMarkers, markDelegatedAgent } from "./handoff-notifications";

/** A presentation failure must never turn an accepted delegation into a retryable dispatch error. */
export async function publishHandoff(paseo: PaseoApi, card: HandoffCard): Promise<void> {
  try {
    const data = HandoffCardSchema.parse(card);
    await paseo.agents.ref(card.requesterAgentId).timeline.append({ type: "plugin", id: `handoff:${card.targetAgentId}`, ...HANDOFF_CARD, data: { ...data } });
  } catch (error) { console.error("paseo-bots: could not display a bot handoff", error); }
}

/** Match check_chat's bot ownership so later requests cannot invalidate earlier handoff cards. */
export async function handoffStatus(host: BotsHost, requesterAgentId: string, targetAgentId: string): Promise<HandoffStatus | null> {
  const paseo = host.requirePaseo();
  const [requester, target] = await Promise.all([paseo.agents.ref(requesterAgentId).refresh(), paseo.agents.ref(targetAgentId).refresh()]);
  if (!requester || !target) return null;
  const requesterBotId = requester.agent.labels?.[BOT_LABEL];
  if (!requesterBotId || !target.agent.labels?.[BOT_LABEL] || target.agent.labels[ASKED_BY_LABEL] !== requesterBotId) throw new Error("This bot conversation belongs to another request.");
  const page = await paseo.agents.ref(targetAgentId).timeline.refetch({ direction: "tail", projection: "projected", limit: 80 });
  const reply = lastTurn(page.entries.map((entry) => entry.item as { type: string; text?: unknown; name?: unknown })).reply;
  const agent = target.agent;
  return {
    state: agent.archivedAt ? "archived" : agent.pendingPermissions?.length ? "permission" : agent.status === "running" || agent.status === "initializing" ? "running" : agent.status === "error" ? "error" : "finished",
    reply: reply.length > 6000 ? `${reply.slice(0, 5998)}…` : reply,
    error: agent.lastError?.slice(0, 1000) || null,
  };
}

export function registerHandoffs(server: PluginServerContext, host: BotsHost, daemon?: Pick<DaemonControl, "labelAgent">): () => Promise<void> {
  const notifications = new HandoffNotifications(host);
  const detachHandoffs = host.attachHandoffs(notifications);
  const retry = () => { if (host.paseo) void notifications.retry().catch((error: unknown) => console.error("paseo-bots: could not retry bot completion updates", error)); };
  const detach = host.onAttach(retry);
  const timer = setInterval(retry, 30_000);
  timer.unref();
  server.addHook("agent.turn.after", async (event, context) => {
    host.attach(context.paseo);
    await notifications.finished(event, context.paseo).catch((error: unknown) => console.error("paseo-bots: could not notify the requesting chat", error));
    retry();
  });
  server.addHook("agent.create.after", async ({ agent }, context) => {
    host.attach(context.paseo);
    await markDelegatedAgent(host, context.paseo, agent, daemon && ((id, labels) => daemon.labelAgent(id, labels))).catch((error: unknown) => console.error("paseo-bots: could not mark a delegated agent for completion reports", error));
  });
  server.addHook("agent.archive.after", async ({ agent }, context) => {
    host.attach(context.paseo);
    await clearReportMarkers(context.paseo, agent.id).catch((error: unknown) => console.error("paseo-bots: could not clear completion report markers", error));
  });
  server.handle(handoffStatusRpc, async ({ requesterAgentId, targetAgentId }, context) => {
    host.attach(context.paseo);
    return { status: await handoffStatus(host, requesterAgentId, targetAgentId) };
  });
  return async () => { clearInterval(timer); detach(); detachHandoffs(); await notifications.stop(); };
}
