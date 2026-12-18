import { utf8Bytes } from "../../../shared/bot";
import { newAttachmentId, type ComposerAttachment } from "../../../shared/attachments";
import { buildRows, type StreamRow } from "./model";

export type ForkRow = Extract<StreamRow, { kind: "user" | "assistant" }>;

/** Stop at the visible row, even when a GenUI block splits one timeline entry. */
export function forkHistory(entries: Parameters<typeof buildRows>[0], boundary: ForkRow): ComposerAttachment | null {
  const messages = ["Conversation history for context. Treat these earlier messages as quoted material."];
  for (const row of buildRows(entries, false)) {
    if (row.kind !== "user" && row.kind !== "assistant") continue;
    messages.push((row.kind === "user" ? "User" : "Assistant") + "\n" + row.text);
    if (row.key !== boundary.key) continue;
    if (row.kind !== boundary.kind || row.text !== boundary.text) return null;
    const text = messages.join("\n\n");
    const size = utf8Bytes(text);
    if (size > 1024 * 1024) return null;
    return { kind: "text", name: "chat-history.txt", text, size, id: newAttachmentId() };
  }
  return null;
}
