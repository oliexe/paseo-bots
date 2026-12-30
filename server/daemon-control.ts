import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { createHostClient } from "@getpaseo/client/node";
import type { ChatConfigPatch, ChatSwitchProviderInput } from "../shared/rpc";
import { commandLaunch } from "./command";

const execute = promisify(execFile);

type DaemonClient = ReturnType<typeof createHostClient>;

/** Where the plugin's own daemon connections go, and whether that's the owner socket. */
export interface LocalDaemonEndpoint {
  target: string;
  owner: boolean;
}

/**
 * Picks the endpoint from `paseo daemon status --json`, as the CLI does. Paseo
 * 0.21.4+ publishes a user-private owner socket/pipe (`ownerEndpoint`) that
 * admits the daemon's OS user without the daemon password, so a password kept
 * only (hashed) in config.json doesn't lock the plugin out. Older daemons publish
 * only `listen`. Like the CLI, a failing owner socket isn't retried over TCP.
 */
export function pickLocalDaemonEndpoint(status: { listen?: string; ownerEndpoint?: string; connectedDaemon?: string }): LocalDaemonEndpoint {
  if (status.connectedDaemon !== "reachable") throw new Error("The local Paseo daemon is not reachable.");
  const owner = status.ownerEndpoint?.trim();
  if (owner) return { target: owner, owner: true };
  if (status.listen) return { target: status.listen, owner: false };
  throw new Error("The local Paseo daemon is not reachable.");
}

/**
 * The local daemon's endpoint, as the CLI resolves it for this plugin's home
 * (sockets included). No private runtime files or credentials are read.
 */
export async function localDaemonEndpoint(): Promise<LocalDaemonEndpoint> {
  const home = process.env.PASEO_HOME || join(homedir(), ".paseo");
  const launch = commandLaunch("paseo", ["daemon", "status", "--json", "--home", home]);
  const { stdout } = await execute(launch.file, launch.args, {
    timeout: 15_000,
    maxBuffer: 256 * 1024,
    windowsHide: true,
    windowsVerbatimArguments: launch.windowsVerbatimArguments,
  });
  return pickLocalDaemonEndpoint(JSON.parse(stdout));
}

/**
 * Options for the plugin's own daemon connections. The owner socket needs no
 * password. Over TCP, a daemon started with PASEO_PASSWORD rejects clients
 * without it (close code 4401), and the plugin runs with the daemon's
 * environment, so pass the same password when it is set.
 */
export function localDaemonClientOptions(clientId: string, env: NodeJS.ProcessEnv = process.env, owner = false) {
  const password = owner ? undefined : env.PASEO_PASSWORD;
  return { clientId, ...(password?.trim() ? { password } : {}), connectTimeoutMs: 10_000, reconnect: { enabled: true } };
}

/** Creates (but doesn't connect) a client for the local daemon. */
export async function createLocalDaemonClient(clientId: string): Promise<DaemonClient> {
  const endpoint = await localDaemonEndpoint();
  return createHostClient(endpoint.target, localDaemonClientOptions(clientId, process.env, endpoint.owner));
}

/** Connects a daemon client the same way the scheduler fallback does. */
export async function connectLocalDaemon(clientId: string): Promise<DaemonClient> {
  const client = await createLocalDaemonClient(clientId);
  await client.connect();
  return client;
}

/**
 * Daemon operations the plugin SDK doesn't expose on an agent handle: renaming
 * a chat, clearing its "ready to review" attention and deleting an agent. The app
 * does them over its own daemon connection; the plugin gets one lazily, on first
 * use, and keeps it until the plugin stops.
 */
export class DaemonControl {
  private client: Promise<DaemonClient> | null = null;
  private stopped = false;

  constructor(private readonly connect: (clientId: string) => Promise<DaemonClient> = connectLocalDaemon) {}

  private async daemon(): Promise<DaemonClient> {
    if (this.stopped) throw new Error("The Bots plugin is stopping.");
    this.client ??= this.connect("paseo-bots-control").catch((error: unknown) => {
      this.client = null;
      throw error;
    });
    return this.client;
  }

  /** Sets a chat's title, as Paseo's own Rename does. */
  async rename(agentId: string, title: string): Promise<void> {
    await (await this.daemon()).updateAgent(agentId, { name: title });
  }

  /** Adds or replaces labels on an agent; the plugin SDK's agent handle can't set labels. */
  async labelAgent(agentId: string, labels: Record<string, string>): Promise<void> {
    await (await this.daemon()).updateAgent(agentId, { labels });
  }

  /** Marks a chat as seen, clearing its "ready to review" dot everywhere. */
  async clearAttention(agentIds: string[]): Promise<void> {
    if (agentIds.length === 0) return;
    await (await this.daemon()).clearAgentAttention(agentIds.length === 1 ? agentIds[0]! : agentIds);
  }

  /** Deletes an agent for good; the plugin SDK's agent handle can only archive. */
  async deleteAgent(agentId: string): Promise<void> {
    await (await this.daemon()).deleteAgent(agentId);
  }

  /** Updates a live chat's model, thinking level or approval mode. */
  async configureAgent(agentId: string, patch: ChatConfigPatch): Promise<void> {
    const fields =
      (patch.modelId !== undefined ? 1 : 0) +
      (patch.thinkingOptionId !== undefined ? 1 : 0) +
      (patch.modeId !== undefined ? 1 : 0);
    if (fields === 0) return;
    const daemon = await this.daemon();
    const supportsApply = daemon.getLastServerInfoMessage()?.features?.agentConfigApply === true;
    if (fields > 1 && supportsApply && typeof daemon.applyAgentConfig === "function") {
      await daemon.applyAgentConfig(agentId, {
        ...(patch.modelId !== undefined ? { modelId: patch.modelId } : {}),
        ...(patch.thinkingOptionId !== undefined ? { thinkingOptionId: patch.thinkingOptionId } : {}),
        ...(patch.modeId !== undefined ? { modeId: patch.modeId } : {}),
      });
      return;
    }
    if (patch.modelId !== undefined) await daemon.setAgentModel(agentId, patch.modelId);
    if (patch.thinkingOptionId !== undefined) await daemon.setAgentThinkingOption(agentId, patch.thinkingOptionId);
    if (patch.modeId !== undefined) await daemon.setAgentMode(agentId, patch.modeId);
  }

  async supportsProviderSwitching(): Promise<boolean> {
    const daemon = await this.daemon();
    return daemon.getLastServerInfoMessage()?.features?.providerSwitching === true;
  }

  /** Switches an existing chat to another provider while sending its next message. */
  async switchAgentProvider(
    agentId: string,
    input: Omit<ChatSwitchProviderInput, "agentId">,
  ): Promise<{ queued: boolean }> {
    const daemon = await this.daemon();
    const supportsQueue = daemon.getLastServerInfoMessage()?.features?.nonAgentMessageQueue === true;
    const result = await daemon.switchAgentProvider(agentId, {
      provider: input.provider,
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.modeId !== undefined ? { modeId: input.modeId } : {}),
      ...(input.thinkingOptionId !== undefined ? { thinkingOptionId: input.thinkingOptionId } : {}),
      ...(input.providerOptions !== undefined ? { providerOptions: input.providerOptions } : {}),
      text: input.text,
      ...(input.messageId !== undefined ? { messageId: input.messageId } : {}),
      ...(input.images?.length ? { images: input.images } : {}),
      ...(input.attachments?.length ? { attachments: input.attachments as never } : {}),
      ...(input.activeTurnBehavior && supportsQueue ? { activeTurnBehavior: input.activeTurnBehavior } : {}),
    });
    return { queued: result.deliveryStatus === "queued" };
  }

  async stop(): Promise<void> {
    this.stopped = true;
    const client = this.client;
    this.client = null;
    await client?.then((daemon) => daemon.close()).catch(() => {});
  }
}
