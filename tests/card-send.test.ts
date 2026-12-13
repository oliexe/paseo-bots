import { describe, expect, it, vi } from "vitest";
import { sendCardText } from "../client/chat/composer/card-send";
import type { PaseoApi } from "../client/paseo";

function fakeApi() {
  const send = vi.fn(async (_text: string, _options?: unknown) => {});
  const ref = vi.fn((_id: string) => ({ send }));
  const api = { agents: { ref } } as unknown as PaseoApi;
  return { api, ref, send };
}

describe("sendCardText", () => {
  it("posts the card text to the chat's agent with steer + a messageId", async () => {
    const { api, ref, send } = fakeApi();
    await sendCardText(api, "agent-1", "hello from a card", "steer");
    expect(ref).toHaveBeenCalledWith("agent-1");
    expect(send).toHaveBeenCalledTimes(1);
    const [text, options] = send.mock.calls[0]!;
    expect(text).toBe("hello from a card");
    expect(options).toMatchObject({ activeTurnBehavior: "steer" });
    expect(typeof (options as { messageId: string }).messageId).toBe("string");
    expect((options as { messageId: string }).messageId.length).toBeGreaterThan(0);
  });

  it("follows the interrupt preference", async () => {
    const { api, send } = fakeApi();
    await sendCardText(api, "agent-1", "x", "interrupt");
    expect(send.mock.calls[0]![1]).toMatchObject({ activeTurnBehavior: "interrupt" });
  });

  it("maps queue to interrupt (activeTurnBehaviorFor)", async () => {
    const { api, send } = fakeApi();
    await sendCardText(api, "agent-1", "x", "queue");
    expect(send.mock.calls[0]![1]).toMatchObject({ activeTurnBehavior: "interrupt" });
  });

  it("is inert without an api", async () => {
    const { send } = fakeApi();
    await expect(sendCardText(null, "agent-1", "x", "steer")).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it("is inert without an agent", async () => {
    const { api, send } = fakeApi();
    await expect(sendCardText(api, null, "x", "steer")).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });
});
