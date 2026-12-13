import type { PluginTheme } from "@getpaseo/plugin";
import { useRef } from "react";
import { Pressable, View } from "react-native";
import { nativeTokens } from "../../native";
import { measureAnchor, useMenu } from "../../ui/Menu";
import { tooltip, tooltipsShown } from "../../ui/Tooltip";
import { useStrings } from "../../i18n";
import { chatStrings } from "../../i18n/chat";
import { formatSessionCost, formatTokenCount, meterTone, ringRotations, type ContextUsage } from "./logic";

type Colors = PluginTheme["colors"];

/** Paseo's palette amber-500, the meter's warning colour. */
const AMBER_500 = "#f59e0b";

/**
 * Paseo's context window meter (components/context-window-meter.tsx): a 28pt slot with a
 * ring glyph, surface3 track, muted progress that turns amber from 70% and destructive
 * above 90%. While a turn runs before any usage arrives it reserves the slot with the
 * track alone. Hovering shows Paseo's tooltip at once; where there are no tooltips (touch,
 * compact) pressing opens the same lines in a small anchored panel.
 */
export function ContextMeter({ colors, usage, pending, glyphSize }: { colors: Colors; usage: ContextUsage | null; pending: boolean; glyphSize: number }) {
  const t = useStrings(chatStrings);
  const tokens = nativeTokens(colors);
  const menu = useMenu();
  const anchor = useRef<View>(null);
  if (!usage) {
    if (!pending) return null;
    return (
      <View style={{ width: 28, height: 28, alignItems: "center", justifyContent: "center" }}>
        <Ring size={glyphSize} stroke={2} percent={0} track={tokens.surface3} progress={tokens.surface3} />
      </View>
    );
  }
  const rounded = Math.round(usage.percent);
  const tone = meterTone(usage.percent);
  const progress = tone === "danger" ? colors.statusDanger : tone === "warning" ? AMBER_500 : colors.foregroundMuted;
  const cost = usage.costUsd !== null ? formatSessionCost(usage.costUsd) : null;
  const tokensLine = t("contextMeter.tokens", { used: formatTokenCount(usage.used), max: formatTokenCount(usage.max) });
  const usedLine = t("contextMeter.used", { percent: rounded });
  const costLine = cost ? t("contextMeter.cost", { cost }) : null;
  const open = async () => {
    if (tooltipsShown()) return;
    const rect = await measureAnchor(anchor);
    if (!rect) return;
    const noop = () => {};
    menu.open({
      anchor: rect,
      align: "end",
      width: 220,
      title: t("contextMeter.title"),
      entries: [
        { label: usedLine, onSelect: noop },
        { label: tokensLine, onSelect: noop },
        ...(costLine ? [{ label: costLine, onSelect: noop }] : []),
      ],
    });
  };
  return (
    <Pressable
      ref={anchor}
      accessibilityRole="button"
      accessibilityLabel={t("contextMeter.label", { percent: rounded })}
      {...tooltip(t("contextMeter.title"), "top", { lines: [usedLine], details: costLine ? [tokensLine, costLine] : [tokensLine], delay: 0 })}
      onPress={() => void open()}
      style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" }}
    >
      <Ring size={glyphSize} stroke={2} percent={usage.percent} track={tokens.surface3} progress={progress} />
    </Pressable>
  );
}

/** A progress ring from plain Views: a track circle plus two clipped half-rings. */
function Ring({ size, stroke, percent, track, progress }: { size: number; stroke: number; percent: number; track: string; progress: string }) {
  const half = size / 2;
  const { right, left } = ringRotations(percent);
  const arc = (rotation: number, offset: number) => ({
    position: "absolute" as const,
    top: 0,
    left: offset,
    width: size,
    height: size,
    borderRadius: half,
    borderWidth: stroke,
    borderTopColor: progress,
    borderRightColor: progress,
    borderBottomColor: "transparent",
    borderLeftColor: "transparent",
    transform: [{ rotate: `${rotation}deg` }],
  });
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      <View style={{ position: "absolute", top: 0, left: 0, width: size, height: size, borderRadius: half, borderWidth: stroke, borderColor: track }} />
      {percent > 0 ? (
        <View style={{ position: "absolute", top: 0, left: half, width: half, height: size, overflow: "hidden" }}>
          <View style={arc(right, -half)} />
        </View>
      ) : null}
      {left !== null ? (
        <View style={{ position: "absolute", top: 0, left: 0, width: half, height: size, overflow: "hidden" }}>
          <View style={arc(left, 0)} />
        </View>
      ) : null}
    </View>
  );
}
