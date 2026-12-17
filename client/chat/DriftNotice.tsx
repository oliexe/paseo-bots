import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { ChatSettingsDrift } from "../../shared/chat";
import { useStrings } from "../i18n";
import { surfaceStrings } from "../i18n/surface";
import { CONTENT_MAX_WIDTH } from "../native";
import { ui } from "../typography";

type Colors = PluginTheme["colors"];

export interface ChatDriftNotice extends ChatSettingsDrift {
  /** "Provider · Model" the chat runs on, and what new chats would use. */
  from: string;
  to: string;
}

/** A quiet line above the composer when the bot changed in ways only a new chat picks up (#54). */
export function DriftNotice({ colors, drift, onNewChat }: { colors: Colors; drift: ChatDriftNotice; onNewChat?(): void }) {
  const t = useStrings(surfaceStrings);
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  const message = drift.provider && drift.setup
    ? t("chat.driftBoth", { from: drift.from, to: drift.to })
    : drift.provider
      ? t("chat.driftProvider", { from: drift.from, to: drift.to })
      : t("chat.driftSetup");
  return (
    <View style={{ width: "100%", alignItems: "center", paddingHorizontal: 16, paddingBottom: 6 }}>
    <View
      accessibilityRole="alert"
      style={{
        width: "100%",
        maxWidth: CONTENT_MAX_WIDTH,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingVertical: 6,
        paddingLeft: 10,
        paddingRight: 4,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      }}
    >
      <Icon name="Info" size={14} color={colors.foregroundMuted} />
      <Text style={{ flex: 1, fontSize: ui(13), color: colors.foregroundMuted }}>{message}</Text>
      {onNewChat ? (
        <Pressable accessibilityRole="button" onPress={onNewChat} hitSlop={6} style={({ pressed }) => ({ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, opacity: pressed ? 0.7 : 1 })}>
          <Text style={{ fontSize: ui(13), fontWeight: "500", color: colors.foreground }}>{t("chat.newChat")}</Text>
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel={t("chat.driftDismiss")} onPress={() => setDismissed(true)} hitSlop={6} style={({ pressed }) => ({ padding: 4, borderRadius: 6, opacity: pressed ? 0.7 : 1 })}>
        <Icon name="X" size={14} color={colors.foregroundMuted} />
      </Pressable>
    </View>
    </View>
  );
}
