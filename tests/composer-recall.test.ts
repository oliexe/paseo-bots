import { describe, expect, it } from "vitest";
import { ComposerRecall, selectSentMessages, type RecallEntry } from "../client/chat/composer/recall";

const user = (text: string): RecallEntry => ({ item: { type: "user_message", text } });
const assistant = (text: string): RecallEntry => ({ item: { type: "assistant_message", text } });

describe("selectSentMessages", () => {
  it("returns user messages newest-first, skipping empty items and consecutive duplicates", () => {
    const entries = [
      user("first"),
      assistant("reply 1"),
      user("   "),
      user("second"),
      user("second"),
      assistant("reply 2"),
      user("first"),
    ];
    expect(selectSentMessages(entries)).toEqual(["first", "second", "first"]);
  });

  it("handles missing or empty timelines", () => {
    expect(selectSentMessages(undefined)).toEqual([]);
    expect(selectSentMessages([])).toEqual([]);
  });
});

describe("ComposerRecall", () => {
  const history = ["latest", "middle\nline 2", "oldest"];
  const get = () => history;

  it("walks backward with ArrowUp from an empty input and forward back to empty with ArrowDown", () => {
    const recall = new ComposerRecall();
    expect(recall.handleKeyPress({ key: "ArrowUp" }, { text: "", selectionStart: 0, selectionEnd: 0 }, get)).toBe("latest");
    expect(recall.handleKeyPress({ key: "ArrowUp" }, { text: "latest", selectionStart: 6, selectionEnd: 6 }, get)).toBe("middle\nline 2");
    // Cursor on line 2: ArrowUp moves inside the multiline message instead of recalling.
    expect(recall.handleKeyPress({ key: "ArrowUp" }, { text: "middle\nline 2", selectionStart: 10, selectionEnd: 10 }, get)).toBeNull();
    // Cursor on line 1: ArrowUp recalls the older message.
    expect(recall.handleKeyPress({ key: "ArrowUp" }, { text: "middle\nline 2", selectionStart: 2, selectionEnd: 2 }, get)).toBe("oldest");
    // At oldest: ArrowUp stays put (no change).
    expect(recall.handleKeyPress({ key: "ArrowUp" }, { text: "oldest", selectionStart: 0, selectionEnd: 0 }, get)).toBeNull();
    // Forward back through multiline (only from last line) to latest, then empty.
    expect(recall.handleKeyPress({ key: "ArrowDown" }, { text: "oldest", selectionStart: 6, selectionEnd: 6 }, get)).toBe("middle\nline 2");
    expect(recall.handleKeyPress({ key: "ArrowDown" }, { text: "middle\nline 2", selectionStart: 2, selectionEnd: 2 }, get)).toBeNull();
    expect(recall.handleKeyPress({ key: "ArrowDown" }, { text: "middle\nline 2", selectionStart: 13, selectionEnd: 13 }, get)).toBe("latest");
    expect(recall.handleKeyPress({ key: "ArrowDown" }, { text: "latest", selectionStart: 6, selectionEnd: 6 }, get)).toBe("");
    expect(recall.handleKeyPress({ key: "ArrowDown" }, { text: "", selectionStart: 0, selectionEnd: 0 }, get)).toBeNull();
  });

  it("does not overwrite user drafts or modified recalled text", () => {
    const recall = new ComposerRecall();
    expect(recall.handleKeyPress({ key: "ArrowUp" }, { text: "draft in progress", selectionStart: 0, selectionEnd: 0 }, get)).toBeNull();
    expect(recall.handleKeyPress({ key: "ArrowUp" }, { text: "", selectionStart: 0, selectionEnd: 0 }, get)).toBe("latest");
    expect(recall.handleKeyPress({ key: "ArrowUp" }, { text: "latest edited", selectionStart: 13, selectionEnd: 13 }, get)).toBeNull();
    expect(recall.isShowing("latest edited")).toBe(false);
  });

  it("ignores modifiers, active text selections, and unrelated keys", () => {
    const recall = new ComposerRecall();
    expect(recall.handleKeyPress({ key: "ArrowUp", shiftKey: true }, { text: "", selectionStart: 0, selectionEnd: 0 }, get)).toBeNull();
    expect(recall.handleKeyPress({ key: "ArrowUp", metaKey: true }, { text: "", selectionStart: 0, selectionEnd: 0 }, get)).toBeNull();
    expect(recall.handleKeyPress({ key: "ArrowUp", ctrlKey: true }, { text: "", selectionStart: 0, selectionEnd: 0 }, get)).toBeNull();
    expect(recall.handleKeyPress({ key: "ArrowUp", altKey: true }, { text: "", selectionStart: 0, selectionEnd: 0 }, get)).toBeNull();
    expect(recall.handleKeyPress({ key: "ArrowUp" }, { text: "", selectionStart: 0, selectionEnd: 2 }, get)).toBeNull();
    expect(recall.handleKeyPress({ key: "Enter" }, { text: "", selectionStart: 0, selectionEnd: 0 }, get)).toBeNull();
  });
});
