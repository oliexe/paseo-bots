import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Children, Fragment, isValidElement, useRef, type ReactNode } from "react";
import { Pressable, Text, View, type LayoutRectangle } from "react-native";
import { nativeTokens } from "../native";
import { ui } from "../typography";
import { measureAnchor } from "./Menu";

type Colors = PluginTheme["colors"];

// Paseo's settings list on phones (settings-screen.tsx, compact): a muted section label over
// a rounded surface1 card, 16 in from the screen edges; rows 52 high with a 20pt icon, a 16pt
// label and a drill-in chevron, divided by hairlines. Used where a phone page lists places
// to go, so the plugin's lists read like Paseo's own.

/** Page padding around grouped sections. */
export const GROUPED_PAGE = { paddingHorizontal: 16, paddingTop: 8 } as const;

export function GroupedSection({ colors, label, action, children }: {
  colors: Colors;
  label?: string;
  /** A trailing button on the label line, e.g. Add. */
  action?: { icon: string; label: string; onPress(anchor: LayoutRectangle): void };
  children: ReactNode;
}) {
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={{ marginTop: 16 }}>
      {label || action ? (
        <View style={{ minHeight: 32, flexDirection: "row", alignItems: "center", paddingLeft: 4, marginBottom: 4 }}>
          <Text style={{ flex: 1, fontSize: ui(14), color: nativeTokens(colors).foregroundExtraMuted }}>{label}</Text>
          {action ? <SectionAction colors={colors} {...action} /> : null}
        </View>
      ) : null}
      {rows.length ? (
        <View style={{ borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface1, overflow: "hidden" }}>
          {rows.map((row, index) => (
            <Fragment key={row.key ?? index}>
              {index > 0 ? <View style={{ height: 1, backgroundColor: colors.border }} /> : null}
              {row}
            </Fragment>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function GroupedRow({ colors, icon, leading, label, hint, note, chevron = true, onPress }: {
  colors: Colors;
  icon?: string;
  /** Replaces the icon, e.g. an app's logo. */
  leading?: ReactNode;
  label: string;
  hint?: string;
  /** A short muted value on the right ("Off", "Pending"). */
  note?: string;
  chevron?: boolean;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={note ? `${label}, ${note}` : label}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 52,
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: pressed ? colors.surface2 : "transparent",
      })}
    >
      {leading ?? (icon ? <Icon name={icon} size={20} color={colors.foregroundMuted} /> : null)}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: ui(16), color: note ? colors.foregroundMuted : colors.foreground }}>{label}</Text>
        {hint ? <Text numberOfLines={1} style={{ fontSize: ui(13), color: colors.foregroundMuted }}>{hint}</Text> : null}
      </View>
      {note ? <Text style={{ fontSize: ui(14), color: colors.foregroundMuted }}>{note}</Text> : null}
      {chevron ? <Icon name="ChevronRight" size={16} color={colors.foregroundMuted} /> : null}
    </Pressable>
  );
}

/** A muted line inside a card, for an empty group. */
export function GroupedNote({ colors, text }: { colors: Colors; text: string }) {
  return <Text style={{ minHeight: 52, paddingHorizontal: 16, paddingVertical: 16, fontSize: ui(15), color: colors.foregroundMuted }}>{text}</Text>;
}

function SectionAction({ colors, icon, label, onPress }: { colors: Colors; icon: string; label: string; onPress(anchor: LayoutRectangle): void }) {
  const ref = useRef<View>(null);
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => void measureAnchor(ref).then((anchor) => anchor && onPress(anchor))}
      style={({ pressed }) => ({ width: 44, height: 44, marginRight: -8, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? colors.surface1 : "transparent" })}
    >
      <Icon name={icon} size={18} color={colors.foregroundMuted} />
    </Pressable>
  );
}
