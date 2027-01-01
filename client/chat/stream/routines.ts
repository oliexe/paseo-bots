import { quietResult, scheduledDelivery, type Delivery } from "../../../shared/routine-delivery";
import type { StreamEntry } from "./model";

interface ScheduledTurn {
  prompt: StreamEntry;
  delivery: Delivery;
  result?: StreamEntry;
}

/**
 * Project only the scheduler's own turn. Keep plugin cards, permission requests,
 * warnings and errors visible. Never rewrite the raw history used by forks or search.
 */
export function routineEntries(entries: StreamEntry[], running: boolean, activeTurnId?: string | null) {
  const turns = new Map<string, ScheduledTurn>();
  let latest: string | undefined;
  for (const entry of entries) {
    if (entry.item.type === "user_message") {
      latest = entry.turnId;
      if (!latest) continue;
      const delivery = scheduledDelivery(entry.item);
      if (delivery) turns.set(latest, { prompt: entry, delivery });
      else turns.delete(latest); // a real user steered this turn
    } else if (entry.turnId) {
      const turn = turns.get(entry.turnId);
      if (turn && entry.item.type === "assistant_message" && String(entry.item.text ?? "").trim()) turn.result = entry;
    }
  }
  const active = running ? activeTurnId ?? latest : null;
  const projected = turns.size ? entries.filter((entry) => {
    const turn = entry.turnId && turns.get(entry.turnId);
    if (!turn) return true;
    switch (entry.item.type) {
      case "user_message": return entry !== turn.prompt;
      case "reasoning":
      case "todo":
      case "tool_call": return false;
      case "assistant_message":
        return entry.turnId !== active && entry === turn.result && !quietResult(turn.delivery, String(entry.item.text));
      default: return true;
    }
  }) : entries;
  return {
    entries: projected,
    hasDetails: projected.length !== entries.length,
    working: !!active && turns.has(active),
  };
}
