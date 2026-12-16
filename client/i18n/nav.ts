import { defineStrings } from "../i18n";

/** Paseo's sidebar, screen titles, Command Center and slash commands. */
export const navStrings = defineStrings({
  resources: {
    en: {
      bots: "Bots",
      backToBots: "Back to Bots",
      routines: "Routines",
      screens: {
        chat: "Chat",
        botSettings: "Bot settings",
        library: "Skills & Tools",
        teams: "Team map",
      },
      commands: {
        openBots: "Open Bots",
        newBot: "New bot",
        toggleModelPicker: "Toggle model picker",
        cycleEffort: "Cycle thinking level",
        cycleMode: "Cycle approval mode",
      },
      learn: {
        description: "Save what the bot just did as a skill",
        argumentHint: "[what to focus on]",
        onlyBotChats: "/learn works in bot chats.",
      },
    },
    "zh-CN": {
      bots: "机器人",
      backToBots: "返回机器人",
      routines: "例行任务",
      screens: {
        chat: "聊天",
        botSettings: "机器人设置",
        library: "技能与工具",
        teams: "团队图",
      },
      commands: {
        openBots: "打开机器人",
        newBot: "新建机器人",
        toggleModelPicker: "切换模型选择器",
        cycleEffort: "切换思考强度",
        cycleMode: "切换审批模式",
      },
      learn: {
        description: "把机器人刚才做的事保存为技能",
        argumentHint: "[重点关注的内容]",
        onlyBotChats: "/learn 只能在机器人聊天中使用。",
      },
    },
  },
});
