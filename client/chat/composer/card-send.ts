// A genui card's Send/button posts as the user to this chat's agent, following
// the same "When the agent is working" preference as the composer. Pure so it
// is unit tested without mounting the stream.
import type { PaseoApi, PaseoAgentSendOptions } from "../../paseo";
import { newMessageId } from "../../sent-attachments";
import { activeTurnBehaviorFor, type SendBehavior } from "./logic";

export function sendCardText(
  api: PaseoApi | null,
  agentId: string | null,
  text: string,
  behavior: SendBehavior,
): Promise<void> {
  if (!api || !agentId) return Promise.resolve();
  const options: PaseoAgentSendOptions = {
    messageId: newMessageId(),
    activeTurnBehavior: activeTurnBehaviorFor(behavior),
  };
  return api.agents.ref(agentId).send(text, options);
}
