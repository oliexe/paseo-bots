import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect } from "react";
import { Animated, Easing, Platform, Pressable, Text, View } from "react-native";
import type { DashboardLampInfo } from "../../shared/dashboard";
import type { useStrings } from "../i18n";
import type { dashboardStrings } from "../i18n/dashboard";
import { useHover, type NativeTokens } from "../native";
import { ui } from "../typography";

export type Colors = PluginTheme["colors"];
export type DashboardTranslator = ReturnType<typeof useStrings<typeof dashboardStrings.resources.en>>;

export const noSelect = { userSelect: "none" } as object;

export function lampColor(lamp: DashboardLampInfo, tokens: NativeTokens): string {
  switch (lamp.kind) {
    case "permission":
      return tokens.statusDotWarning;
    case "error":
      return tokens.statusDotDanger;
    case "running":
      return tokens.statusDotRunning;
    case "idle":
      return tokens.statusDotSuccess;
    case "closed":
      return tokens.foregroundExtraMuted;
  }
}

export function lampLabel(lamp: DashboardLampInfo, t: DashboardTranslator): string {
  switch (lamp.kind) {
    case "permission":
      return t("lamp.permission");
    case "error":
      return t("lamp.error");
    case "running":
      return lamp.initializing ? t("lamp.starting") : t("lamp.running");
    case "closed":
      return t("lamp.closed");
    case "idle":
      return lamp.attention ? t("lamp.review") : t("lamp.idle");
  }
}

export function formatRelativeTime(iso: string | null | undefined, t: DashboardTranslator): string {
  if (!iso) return "";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return t("time.justNow");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t("time.minutesAgo", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("time.hoursAgo", { count: hours });
  const days = Math.round(hours / 24);
  if (days < 30) return t("time.daysAgo", { count: days });
  const date = new Date(then);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}-${day}`;
}

// One shared animation loop drives every pulsing running indicator on the screen.
const PULSE_PERIOD_MS = 1600;
const pulseProgress = new Animated.Value(0);
let pulseUsers = 0;
let pulseLoop: Animated.CompositeAnimation | null = null;

function usePulseClock(): Animated.Value {
  useEffect(() => {
    pulseUsers += 1;
    if (!pulseLoop) {
      pulseProgress.setValue(0);
      pulseLoop = Animated.loop(
        Animated.timing(pulseProgress, {
          toValue: 1,
          duration: PULSE_PERIOD_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: Platform.OS !== "web",
        }),
      );
      pulseLoop.start();
    }
    return () => {
      pulseUsers -= 1;
      if (pulseUsers === 0 && pulseLoop) {
        pulseLoop.stop();
        pulseLoop = null;
      }
    };
  }, []);
  return pulseProgress;
}

export function StatusLamp({ lamp, label, tokens }: { lamp: DashboardLampInfo; label: string; tokens: NativeTokens }) {
  const color = lampColor(lamp, tokens);
  if (lamp.kind === "running") return <PulsingLamp color={color} label={label} />;
  const dimmed = lamp.kind === "idle" && !lamp.attention;
  return (
    <View
      accessibilityLabel={label}
      style={{ width: 14, height: 14, alignItems: "center", justifyContent: "center", flexShrink: 0 }}
    >
      <View
        style={{
          width: 7,
          height: 7,
          borderRadius: 3.5,
          backgroundColor: color,
          opacity: lamp.kind === "closed" ? 0.55 : dimmed ? 0.85 : 1,
        }}
      />
    </View>
  );
}

function PulsingLamp({ color, label }: { color: string; label: string }) {
  const progress = usePulseClock();
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.9] });
  const opacity = progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.55, 0.15, 0] });
  return (
    <View
      accessibilityLabel={label}
      style={{ width: 14, height: 14, alignItems: "center", justifyContent: "center", flexShrink: 0 }}
    >
      <Animated.View
        style={{
          position: "absolute",
          width: 8,
          height: 8,
          borderRadius: 4,
          backgroundColor: color,
          opacity,
          transform: [{ scale }],
        }}
      />
      <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: color }} />
    </View>
  );
}

export function EmptyChatHint({ colors, text }: { colors: Colors; text: string }) {
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 10 }}>
      <Text style={{ fontSize: ui(12), color: colors.foregroundMuted }}>{text}</Text>
    </View>
  );
}

export function StateCard({
  colors,
  icon,
  title,
  description,
  action,
}: {
  colors: Colors;
  icon: string;
  title: string;
  description: string;
  action?: { label: string; onPress(): void };
}) {
  const { hovered, hoverProps } = useHover();
  return (
    <View
      style={{
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        paddingVertical: 36,
        paddingHorizontal: 20,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      }}
    >
      <Icon name={icon} size={22} color={colors.foregroundMuted} />
      <Text style={{ fontSize: ui(14), fontWeight: "600", color: colors.foreground, textAlign: "center" }}>
        {title}
      </Text>
      <Text style={{ fontSize: ui(12), color: colors.foregroundMuted, textAlign: "center", maxWidth: 380, lineHeight: 18 }}>
        {description}
      </Text>
      {action ? (
        <Pressable
          accessibilityRole="button"
          onPress={action.onPress}
          {...hoverProps}
          style={({ pressed }) => [
            {
              marginTop: 4,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 7,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: pressed || hovered ? colors.surface2 : colors.surface0,
            },
            noSelect,
          ]}
        >
          <Text style={{ fontSize: ui(12), fontWeight: "500", color: colors.foreground }}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
