import type { PluginClientContext } from "@getpaseo/plugin/client";
import { BOT_LABEL } from "../shared/bot";
import { LEARN_COMMAND, learnPrompt } from "../shared/skills";
import { tr } from "./i18n";
import { navStrings } from "./i18n/nav";

/**
 * The standard agent composer has no per-agent command registration filter.
 * Keep /learn in Bots' own composer and use a distinct name in Paseo's view
 * so providers such as Antigravity can still receive their native /learn.
 */
export function registerBotLearnCommand(client: Pick<PluginClientContext, "addSlashCommand">) {
  return client.addSlashCommand({
    ...LEARN_COMMAND,
    name: "bot-learn",
    description: navStrings.message("learn.description"),
    argumentHint: navStrings.message("learn.argumentHint"),
    context: "agent",
    async onSubmit({ agent, args, paseo }) {
      if (!agent.labels[BOT_LABEL]) throw new Error(tr(navStrings, "learn.onlyBotChats"));
      await paseo.agents.ref(agent.id).send(learnPrompt(args));
    },
  });
}
