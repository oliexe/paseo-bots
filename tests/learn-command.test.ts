import { describe, expect, it, vi } from "vitest";
import type { PluginClientSlashCommandContribution, PluginText } from "@getpaseo/plugin/client";
import { registerBotLearnCommand } from "../client/learn-command";
import { BOT_LABEL } from "../shared/bot";
import { expandLearn, LEARN_COMMAND, learnPrompt } from "../shared/skills";

type AgentCommand = Extract<PluginClientSlashCommandContribution<PluginText>, { context: "agent" }>;

function registration() {
  const addSlashCommand = vi.fn<Parameters<typeof registerBotLearnCommand>[0]["addSlashCommand"]>(() => () => {});
  registerBotLearnCommand({ addSlashCommand });
  expect(addSlashCommand).toHaveBeenCalledOnce();
  const contribution = addSlashCommand.mock.calls[0]![0];
  expect(contribution.context).toBe("agent");
  return contribution as AgentCommand;
}

function submitContext(labels: Record<string, string>, args = "") {
  const send = vi.fn(async (_text: string) => {});
  const ref = vi.fn((_id: string) => ({ send }));
  const context = { agent: { id: "agent-1", labels }, args, paseo: { agents: { ref } } } as unknown as Parameters<AgentCommand["onSubmit"]>[0];
  return { send, ref, context };
}

describe("Bots learning slash commands", () => {
  it("registers a distinct name in Paseo's standard agent view without replacing provider /learn", () => {
    expect(registration().name).toBe("bot-learn");
    expect(LEARN_COMMAND.name).toBe("learn");
    expect(expandLearn("/learn focus on tests")).toBe(learnPrompt("focus on tests"));
  });

  it("sends the same learning prompt in a Bot chat opened in Paseo's view", async () => {
    const { send, ref, context } = submitContext({ [BOT_LABEL]: "bot-1" }, "focus on tests");
    await registration().onSubmit(context);
    expect(ref).toHaveBeenCalledWith("agent-1");
    expect(send).toHaveBeenCalledExactlyOnceWith(learnPrompt("focus on tests"));
  });

  it("rejects /bot-learn outside Bot chats without sending a message", async () => {
    const { ref, send, context } = submitContext({}, "focus on tests");
    await expect(registration().onSubmit(context)).rejects.toThrow("/bot-learn works in bot chats.");
    expect(ref).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
