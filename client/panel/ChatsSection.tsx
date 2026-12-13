import { SettingsCard, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useBotHost } from "../data";
import type { PanelProps } from "./BotPanel";

const NOTIFY_HINTS = {
  chats: "When a reply finishes and you're not reading the chat. Routine runs stay quiet",
  all: "When any reply finishes, routine runs included, and you're not reading the chat",
  off: "Never",
} as const;

/** How the bot's chats reach you: notifications, where they live, and its place in Paseo's sidebar. */
export function ChatsSection({ bot, localHost, sidebarPinned, onToggleSidebar, onPatch }: PanelProps) {
  const host = useBotHost(bot.hostId, localHost);
  return (
    <>
      <SettingsSection
        title="Notifications"
        info="Paseo notifications for this bot's replies. A reply that is only a silence marker, such as NO_REPLY or [SILENT], never notifies."
      >
        <SettingsCard>
          <SettingsSelect
            label="Notify me"
            hint={host.isLocal ? NOTIFY_HINTS[bot.notify] : "Only bots on this host can notify"}
            value={bot.notify}
            disabled={!host.isLocal}
            options={[
              { label: "For chats", value: "chats" },
              { label: "For chats and routines", value: "all" },
              { label: "Off", value: "off" },
            ]}
            onValueChange={(notify) => onPatch({ notify })}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection
        title="Where chats live"
        info="Bots keeps chats in a background workspace that only Bots shows. A visible workspace also lists them in Paseo's sidebar and in tools that read Paseo's agents, such as agent dashboards. Existing chats stay where they are."
      >
        <SettingsCard>
          <SettingsSelect
            label="Chat workspace"
            hint={bot.chatWorkspace === "visible" ? "New chats also appear in Paseo's sidebar, and Paseo notifies for them itself" : "New chats appear only in Bots"}
            value={bot.chatWorkspace}
            options={[
              { label: "Background", value: "background" },
              { label: "Visible", value: "visible" },
            ]}
            onValueChange={(chatWorkspace) => onPatch({ chatWorkspace })}
          />
        </SettingsCard>
      </SettingsSection>
      {onToggleSidebar ? (
        <SettingsSection title="Paseo sidebar" info="Pinned bots get their own row under Bots in Paseo's sidebar, with their status. Pressing it opens the bot's latest chat.">
          <SettingsCard>
            <SettingsSwitch label="Show in Paseo's sidebar" hint={sidebarPinned ? "Pinned under Bots" : "Only in the Bots list"} value={!!sidebarPinned} onValueChange={() => onToggleSidebar()} />
          </SettingsCard>
        </SettingsSection>
      ) : null}
    </>
  );
}
