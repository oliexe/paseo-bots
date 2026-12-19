import type { PluginTheme } from "@getpaseo/plugin";
import { useMemo } from "react";
import { ExternalLink } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { grayscaleAvatar, SPLASH_LINEUP, spriteAvatar } from "../shared/avatar";
import { PLUGIN_VERSION } from "../shared/version";
import { PixelSprite } from "./Avatar";
import { nativeTokens } from "./native";
import { ui } from "./typography";
import { HeaderButton } from "./ui/HeaderButton";
import { useStrings } from "./i18n";
import { surfaceStrings } from "./i18n/surface";

type Colors = PluginTheme["colors"];

const AVATAR_SIZE = 48;
const REPOSITORY_URL = "https://github.com/oliexe/paseo-bots";

/** Shown in the chat pane before a bot is picked: six generated bots in grayscale over a small name and version footnote, and the repository at the bottom. */
export function Splash({ colors, background, sidebarOpen, onToggleSidebar }: { colors: Colors; background?: string; sidebarOpen?: boolean; onToggleSidebar?: () => void }) {
  const t = useStrings(surfaceStrings);
  const dark = nativeTokens(colors).dark;
  const lineup = useMemo(
    () =>
      SPLASH_LINEUP.map((entry) => {
        return { key: entry.sprite, gray: grayscaleAvatar(spriteAvatar(entry.sprite, entry.palette, entry.accent, { dark })) };
      }),
    [dark],
  );

  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 16, backgroundColor: background ?? colors.surface0 }}>
      {onToggleSidebar ? (
        <View style={{ position: "absolute", top: 5, left: 8 }}>
          <HeaderButton
            colors={colors}
            compact={false}
            icon="PanelLeft"
            label={sidebarOpen ? t("chat.hideSidebar") : t("chat.showSidebar")}
            expanded={sidebarOpen}
            onPress={onToggleSidebar}
          />
        </View>
      ) : null}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 12, maxWidth: 6 * AVATAR_SIZE + 5 * 12 }}>
        {lineup.map((entry) => (
          <PixelSprite key={entry.key} sprite={entry.gray} size={AVATAR_SIZE} />
        ))}
      </View>
      <View style={{ alignItems: "center", gap: 2 }}>
        <Text style={{ fontSize: ui(12), color: colors.foregroundMuted }}>paseo-bots</Text>
        <Text style={{ fontSize: ui(11), color: colors.foregroundMuted, opacity: 0.7 }}>v{PLUGIN_VERSION}</Text>
      </View>
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 16, alignItems: "center" }}>
        <ExternalLink href={REPOSITORY_URL} accessibilityLabel={t("splash.github")}>
          GitHub
        </ExternalLink>
      </View>
    </View>
  );
}
