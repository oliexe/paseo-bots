import { SettingsCard, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useBotHost } from "../data";
import type { PanelProps } from "./BotPanel";

const NOTIFY_HINTS = {
  chats: "Replies you aren't reading",
  all: "Replies and routine runs",
  off: "No notifications",
} as const;

/** How the bot's chats reach you: notifications, where they live, and its place in Paseo's sidebar. */
export function ChatsSection({ bot, localHost, sidebarPinned, onToggleSidebar, onPatch }: PanelProps) {
  const host = useBotHost(bot.hostId, localHost);
  return (
    <>
      <SettingsSection
        title="Notifications"
        info="A Paseo notification when a reply finishes in a chat you aren't reading. Routine runs notify only with For chats and routines. A reply that is only a silence marker, such as NO_REPLY or [SILENT], never notifies."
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
        info="Bots keeps chats in a background workspace that only Bots shows. A visible workspace also lists them in Paseo's sidebar and in tools that read Paseo's agents, such as agent dashboards, and Paseo sends their notifications itself. Existing chats stay where they are."
      >
        <SettingsCard>
          <SettingsSelect
            label="Chat workspace"
            hint={bot.chatWorkspace === "visible" ? "New chats also show in Paseo's sidebar" : "New chats show only in Bots"}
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
