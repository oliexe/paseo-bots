import { SettingsCard, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useBotHost } from "../data";
import type { PanelProps } from "./BotPanel";
import { useStrings } from "../i18n";
import { panelStrings } from "../i18n/panel";

/** How the bot's chats reach you: notifications, where they live, and its place in Paseo's sidebar. */
export function ChatsSection({ bot, localHost, sidebarPinned, onToggleSidebar, onPatch }: PanelProps) {
  const host = useBotHost(bot.hostId, localHost);
  const t = useStrings(panelStrings);
  return (
    <>
      <SettingsSection
        title={t("chats.notifyTitle")}
        info={t("chats.notifyInfo")}
      >
        <SettingsCard>
          <SettingsSelect
            label={t("chats.notifyMe")}
            hint={host.isLocal ? t(`chats.notifyHints.${bot.notify}`) : t("chats.remoteNotify")}
            value={bot.notify}
            disabled={!host.isLocal}
            options={[
              { label: t("chats.forChats"), value: "chats" },
              { label: t("chats.forChatsAndRoutines"), value: "all" },
              { label: t("common.off"), value: "off" },
            ]}
            onValueChange={(notify) => onPatch({ notify })}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection
        title={t("chats.whereTitle")}
        info={t("chats.whereInfo")}
      >
        <SettingsCard>
          <SettingsSelect
            label={t("chats.workspace")}
            hint={bot.chatWorkspace === "visible" ? t("chats.visibleHint") : t("chats.backgroundHint")}
            value={bot.chatWorkspace}
            options={[
              { label: t("chats.background"), value: "background" },
              { label: t("chats.visible"), value: "visible" },
            ]}
            onValueChange={(chatWorkspace) => onPatch({ chatWorkspace })}
          />
        </SettingsCard>
      </SettingsSection>
      {onToggleSidebar ? (
        <SettingsSection title={t("chats.sidebarTitle")} info={t("chats.sidebarInfo")}>
          <SettingsCard>
            <SettingsSwitch label={t("chats.showInSidebar")} hint={sidebarPinned ? t("chats.pinned") : t("chats.notPinned")} value={!!sidebarPinned} onValueChange={() => onToggleSidebar()} />
          </SettingsCard>
        </SettingsSection>
      ) : null}
    </>
  );
}
