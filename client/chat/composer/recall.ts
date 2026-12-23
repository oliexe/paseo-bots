/**
 * Pure composer prompt-history recall matching Paseo's `ComposerRecall` and
 * `selectAgentSentMessages`. Keeps no React or DOM dependencies so it is unit tested.
 */

export interface RecallEntry {
  item: { type: string; text?: string };
}

export interface RecallKeyEvent {
  key?: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

export interface RecallInputState {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

/** Collects non-empty user messages from newest to oldest, dropping consecutive duplicates. */
export function selectSentMessages(entries: readonly RecallEntry[] | undefined): string[] {
  if (!entries || entries.length === 0) return [];
  const messages: string[] = [];
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const item = entries[i]!.item;
    if (item.type !== "user_message") continue;
    const text = typeof item.text === "string" ? item.text : "";
    if (text.trim().length === 0) continue;
    if (messages[messages.length - 1] !== text) messages.push(text);
  }
  return messages;
}

function isOnFirstLine(text: string, offset: number): boolean {
  return !text.slice(0, offset).includes("\n");
}

function isOnLastLine(text: string, offset: number): boolean {
  return !text.slice(offset).includes("\n");
}

/**
 * Tracks Up/Down arrow history traversal inside the composer without losing
 * user edits: modifying a recalled message drops recall mode automatically.
 */
export class ComposerRecall {
  private recalled: { index: number; text: string } | null = null;

  isShowing(text: string): boolean {
    return this.recalled !== null && this.recalled.text === text;
  }

  handleKeyPress(
    event: RecallKeyEvent,
    input: RecallInputState,
    getMessages: () => readonly string[],
  ): string | null {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return null;
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return null;
    if (input.selectionStart !== input.selectionEnd) return null;

    const { text, selectionStart } = input;
    const active = this.isShowing(text) ? this.recalled : null;
    if (active) {
      if (event.key === "ArrowUp") {
        return isOnFirstLine(text, selectionStart) ? this.show(getMessages(), active.index + 1) : null;
      }
      if (!isOnLastLine(text, selectionStart)) return null;
      if (active.index === 0) {
        this.recalled = null;
        return "";
      }
      return this.show(getMessages(), active.index - 1);
    }

    this.recalled = null;
    if (event.key !== "ArrowUp" || text.length > 0) return null;
    return this.show(getMessages(), 0);
  }

  private show(messages: readonly string[], index: number): string | null {
    const next = messages[index];
    if (next === undefined) return null;
    this.recalled = { index, text: next };
    return next;
  }
}
