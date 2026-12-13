import { useRpc } from "@getpaseo/plugin/client";
import { useEffect, useRef } from "react";
import { chatSeenRpc } from "../shared/rpc";

/** Re-reported while the chat stays on screen, inside the server's 45 s window. */
const HEARTBEAT_MS = 30_000;

/**
 * Tells the daemon the user is reading this chat while it's on screen: its "ready to review"
 * dot clears (when it opens, and again when a reply lands), and replies don't notify.
 * Only chats on the plugin's own host: the plugin can't reach another daemon.
 */
export function useChatSeen(chatId: string | null, local: boolean, visible: boolean, needsAttention: boolean, loaded: boolean): void {
  const seen = useRpc(chatSeenRpc);
  const seenRef = useRef(seen);
  seenRef.current = seen;
  const active = !!chatId && local && visible && loaded;

  useEffect(() => {
    if (!active || !chatId) return;
    const report = () => void seenRef.current({ agentIds: [chatId], visible: true }).catch(() => {});
    report();
    const timer = setInterval(report, HEARTBEAT_MS);
    return () => {
      clearInterval(timer);
      void seenRef.current({ agentIds: [chatId], visible: false }).catch(() => {});
    };
  }, [active, chatId]);

  // A reply that finishes while the chat is open is already read.
  useEffect(() => {
    if (active && chatId && needsAttention) void seenRef.current({ agentIds: [chatId], visible: true }).catch(() => {});
  }, [active, chatId, needsAttention]);
}
