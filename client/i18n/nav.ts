import { defineStrings } from "../i18n";

/** Paseo's sidebar, screen titles, Command Center and slash commands. */
export const navStrings = defineStrings({
  resources: {
    en: {
      bots: "Bots",
      dashboard: "Overview",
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
        openDashboard: "Open Bots overview",
        openLatestBotChat: "Open latest bot chat",
        newBot: "New bot",
        toggleModelPicker: "Toggle model picker",
        cycleEffort: "Cycle thinking level",
        cycleMode: "Cycle approval mode",
      },
      learn: {
        description: "Save what the bot just did as a skill",
        argumentHint: "[what to focus on]",
        onlyBotChats: "/bot-learn works in bot chats.",
      },
    },
    "zh-CN": {
      bots: "机器人",
      dashboard: "机器人总览",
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
        openDashboard: "打开机器人总览",
        openLatestBotChat: "打开最近的机器人聊天",
        newBot: "新建机器人",
        toggleModelPicker: "切换模型选择器",
        cycleEffort: "切换思考强度",
        cycleMode: "切换审批模式",
      },
      learn: {
        description: "把机器人刚才做的事保存为技能",
        argumentHint: "[重点关注的内容]",
        onlyBotChats: "/bot-learn 只能在机器人聊天中使用。",
      },
    },
    "ko": {
      bots: "Bots",
      dashboard: "봇 개요",
      backToBots: "Bots로 돌아가기",
      routines: "루틴",
      screens: {
        chat: "채팅",
        botSettings: "봇 설정",
        library: "스킬 및 도구",
        teams: "팀 구성",
      },
      commands: {
        openBots: "Bots 열기",
        openDashboard: "봇 개요 열기",
        openLatestBotChat: "최근 봇 채팅 열기",
        newBot: "새 봇",
        toggleModelPicker: "모델 선택기 열기·닫기",
        cycleEffort: "사고 수준 전환",
        cycleMode: "승인 모드 전환",
      },
      learn: {
        description: "봇이 방금 한 작업을 스킬로 저장해요",
        argumentHint: "[중점적으로 볼 내용]",
        onlyBotChats: "/bot-learn은 봇 채팅에서 사용할 수 있어요.",
      },
    },
    es: {
      bots: "Bots",
      dashboard: "Resumen",
      backToBots: "Volver a Bots",
      routines: "Rutinas",
      screens: {
        chat: "Conversación",
        botSettings: "Configuración del bot",
        library: "Habilidades y herramientas",
        teams: "Mapa del equipo",
      },
      commands: {
        openBots: "Abrir Bots",
        openDashboard: "Abrir resumen de Bots",
        openLatestBotChat: "Abrir el último chat del bot",
        newBot: "Bot nuevo",
        toggleModelPicker: "Mostrar u ocultar el selector de modelo",
        cycleEffort: "Cambiar el nivel de pensamiento",
        cycleMode: "Cambiar el modo de aprobación",
      },
      learn: {
        description: "Guardar lo que el bot acaba de hacer como una habilidad",
        argumentHint: "[en qué enfocarse]",
        onlyBotChats: "/bot-learn funciona en las conversaciones con bots.",
      },
    },
  },
});
