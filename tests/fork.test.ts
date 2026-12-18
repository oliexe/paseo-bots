import { expect, it } from "vitest";
import { forkHistory, type ForkRow } from "../client/chat/stream/fork";
import { composerDraftKey } from "../client/chat/composer/logic";
import { chatScreen } from "../client/screen-navigation";
import { toWire } from "../shared/attachments";

const entries = ["first", "reply", "later"].map((text, i) => ({
  provider: "test", timestamp: "2026-01-01", seqStart: i, seqEnd: i,
  item: { type: i === 1 ? "assistant_message" : "user_message", text },
}));
const row: ForkRow = { key: "e1", timestamp: 0, kind: "assistant", phase: "complete", text: "reply" };

it("includes the selected message only through the boundary and keeps it separate from the prompt", () => {
  const attachment = forkHistory(entries, row)!;
  const wire = toWire([attachment]);
  expect(wire.attachments[0]).toMatchObject({ type: "text", text: expect.stringMatching(/first.*reply$/s) });
  expect(forkHistory(entries, { kind: "user", timestamp: 0, key: "e0", text: "first" })).toMatchObject({ text: expect.stringMatching(/first$/) });
  expect(forkHistory(entries, { ...row, key: "missing" })).toBeNull();
  expect(forkHistory(entries, { ...row, text: "edited" })).toBeNull();
});

it("isolates each fork from the source and the shared new chat draft across navigation", () => {
  const route = chatScreen({ botId: "b", chatId: null, forkId: "fork1" }, "Bot");
  expect(route.params).toEqual({ botId: "b", title: "Bot", draftId: "fork1", forkId: "fork1" });
  expect(new Set([composerDraftKey("h", "b", "source"), ...[undefined, "fork1", "fork2"].map(id => composerDraftKey("h", "b", null, id))]).size).toBe(4);
});
