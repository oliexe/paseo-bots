import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { ActivityIndicator, Platform, Pressable, Text, View, type LayoutRectangle } from "react-native";
import { nativeTokens, useHover } from "../native";
import { ui } from "../typography";
import { tooltip } from "./Tooltip";
import { useStrings } from "../i18n";
import { surfaceStrings } from "../i18n/surface";

// Paseo's DropdownMenu (components/ui/menu): an anchored popover on desktop and a
// bottom sheet on compact. Plugins get no menu component inside a surface, so this
// reproduces its geometry: rows 28 high (40 on compact), inset 4 with 8 padding and
// radius 6, a 16pt leading slot with a 14pt icon, 14pt labels on an 18 line, a
// surface1 card with a borderAccent frame, radius 8 and shadow md.

type Colors = PluginTheme["colors"];

const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 4;
const POPOVER_BORDER = 2;
const MIN_SIDE_SPACE = 160;

export type MenuEntry =
  | {
      kind?: "item";
      label: string;
      icon?: string;
      /** Replaces the icon, e.g. a team's logo. */
      leading?: ReactNode;
      /** The current choice in a switcher; gets Paseo's trailing check. */
      selected?: boolean;
      destructive?: boolean;
      disabled?: boolean;
      /** Shown on the right, e.g. a shortcut or current value. */
      trailing?: string;
      onSelect(): void | Promise<void>;
      /** Label while `onSelect` is running, e.g. "Archiving...". Keeps the menu open until it finishes. */
      pendingLabel?: string;
    }
  | {
      kind: "swatches";
      label: string;
      icon?: string;
      value: string | null;
      options: readonly { id: string; label: string; color: string }[];
      clearLabel?: string;
      onChoose(id: string | null): void;
    }
  | { kind: "header"; label: string; subtitle?: string; leading?: ReactNode }
  | { kind: "separator" };

export type MenuSpec = {
  /** Window coordinates of the trigger, or of the pointer for context menus. */
  anchor: LayoutRectangle;
  align?: "start" | "end";
  /** Native widths: 220 for project menus, 260 for workspace menus. */
  width?: number;
  /** Maximum height of the desktop popover before it scrolls (still clamped to the viewport). */
  maxHeight?: number;
  /** Sheet title on compact, e.g. "Bot actions". */
  title: string;
} & (
  | { entries: MenuEntry[]; render?: never }
  | { render(onClose: () => void): ReactNode; entries?: never }
);

export interface PopoverLayout {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  visibleHeight: number;
  scrollable: boolean;
}

/** Positions a desktop menu popover within `origin` and caps its height so long lists scroll. */
export function computePopoverLayout({
  anchor,
  origin,
  width: requestedWidth,
  align = "start",
  contentHeight,
  maxHeight: requestedMaxHeight,
}: {
  anchor: LayoutRectangle;
  origin: LayoutRectangle;
  width: number;
  align?: "start" | "end";
  contentHeight: number;
  maxHeight?: number;
}): PopoverLayout {
  const width = origin.width > 0 ? Math.min(requestedWidth, Math.max(0, origin.width - VIEWPORT_MARGIN * 2)) : requestedWidth;
  const relX = anchor.x - origin.x;
  const relY = anchor.y - origin.y;
  const rawLeft = align === "end" ? relX + anchor.width - width : relX;
  const left = origin.width > 0 ? Math.max(VIEWPORT_MARGIN, Math.min(rawLeft, origin.width - width - VIEWPORT_MARGIN)) : Math.max(VIEWPORT_MARGIN, rawLeft);

  const totalHeight = contentHeight + POPOVER_BORDER;
  const belowTop = relY + anchor.height + ANCHOR_GAP;
  const cap = (available: number) => Math.max(0, requestedMaxHeight !== undefined ? Math.min(requestedMaxHeight, available) : available);

  if (origin.height <= 0) {
    const maxHeight = Math.max(POPOVER_BORDER, requestedMaxHeight ?? totalHeight);
    const visibleHeight = contentHeight > 0 ? Math.min(totalHeight, maxHeight) : 0;
    return {
      left,
      top: Math.max(VIEWPORT_MARGIN, belowTop),
      width,
      maxHeight,
      visibleHeight,
      scrollable: contentHeight > 0 && totalHeight > maxHeight,
    };
  }

  const viewportMax = Math.max(POPOVER_BORDER, origin.height - VIEWPORT_MARGIN * 2);
  const spaceBelow = Math.max(0, origin.height - VIEWPORT_MARGIN - belowTop);
  const spaceAbove = Math.max(0, relY - ANCHOR_GAP - VIEWPORT_MARGIN);
  const belowCap = cap(spaceBelow);
  const aboveCap = cap(spaceAbove);
  const viewportCap = cap(viewportMax);

  if (contentHeight <= 0) {
    return {
      left,
      top: Math.max(VIEWPORT_MARGIN, belowTop),
      width,
      maxHeight: Math.max(POPOVER_BORDER, belowCap, aboveCap, viewportCap),
      visibleHeight: 0,
      scrollable: false,
    };
  }

  if (totalHeight <= belowCap) {
    return { left, top: belowTop, width, maxHeight: belowCap, visibleHeight: totalHeight, scrollable: false };
  }
  if (totalHeight <= aboveCap) {
    const top = Math.max(VIEWPORT_MARGIN, relY - ANCHOR_GAP - totalHeight);
    return { left, top, width, maxHeight: aboveCap, visibleHeight: totalHeight, scrollable: false };
  }

  if (Math.max(belowCap, aboveCap) >= MIN_SIDE_SPACE || viewportCap < MIN_SIDE_SPACE) {
    if (belowCap >= aboveCap) {
      const maxHeight = Math.max(POPOVER_BORDER, belowCap);
      const visibleHeight = Math.min(totalHeight, maxHeight);
      return { left, top: belowTop, width, maxHeight, visibleHeight, scrollable: totalHeight > maxHeight };
    }
    const maxHeight = Math.max(POPOVER_BORDER, aboveCap);
    const visibleHeight = Math.min(totalHeight, maxHeight);
    const top = Math.max(VIEWPORT_MARGIN, relY - ANCHOR_GAP - visibleHeight);
    return { left, top, width, maxHeight, visibleHeight, scrollable: totalHeight > maxHeight };
  }

  const maxHeight = Math.max(POPOVER_BORDER, viewportCap);
  const visibleHeight = Math.min(totalHeight, maxHeight);
  const top = Math.max(VIEWPORT_MARGIN, Math.min(belowTop, origin.height - VIEWPORT_MARGIN - visibleHeight));
  return { left, top, width, maxHeight, visibleHeight, scrollable: totalHeight > maxHeight };
}

interface MenuApi {
  provided: boolean;
  open(spec: MenuSpec): void;
  close(): void;
}

const MenuContext = createContext<MenuApi>({ provided: false, open: () => {}, close: () => {} });

export function useMenu(): MenuApi {
  return useContext(MenuContext);
}

/** Window rectangle of a view, for anchoring a menu to it. */
export function measureAnchor(ref: RefObject<View | null>): Promise<LayoutRectangle | null> {
  return new Promise((resolve) => {
    const node = ref.current;
    if (!node) return resolve(null);
    node.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
  });
}

/** Props for a Pressable that opens a context menu on right-click (web and desktop only, like Paseo). */
export function contextMenuProps(onOpen: (anchor: LayoutRectangle) => void): object {
  if (Platform.OS !== "web") return {};
  return {
    onContextMenu: (event: { preventDefault?: () => void; nativeEvent: { clientX?: number; clientY?: number; pageX?: number; pageY?: number } }) => {
      event.preventDefault?.();
      const x = event.nativeEvent.clientX ?? event.nativeEvent.pageX ?? 0;
      const y = event.nativeEvent.clientY ?? event.nativeEvent.pageY ?? 0;
      onOpen({ x, y, width: 0, height: 0 });
    },
  };
}

// This plugin typechecks without the DOM library. Declare only what this module uses.
const dom = globalThis as unknown as {
  addEventListener?: (type: "keydown", listener: (event: { key: string; stopPropagation(): void }) => void, capture?: boolean) => void;
  removeEventListener?: (type: "keydown", listener: (event: { key: string; stopPropagation(): void }) => void, capture?: boolean) => void;
};

export function MenuProvider({ colors, compact, children }: { colors: Colors; compact: boolean; children: ReactNode }) {
  const [spec, setSpec] = useState<MenuSpec | null>(null);
  const [openId, setOpenId] = useState(0);
  const [origin, setOrigin] = useState<LayoutRectangle>({ x: 0, y: 0, width: 0, height: 0 });
  const root = useRef<View>(null);
  const close = useCallback(() => setSpec(null), []);
  const open = useCallback((next: MenuSpec) => {
    void measureAnchor(root).then((rect) => {
      if (rect) setOrigin(rect);
      setOpenId((id) => id + 1);
      setSpec(next);
    });
  }, []);
  const api = useMemo(() => ({ provided: true, open, close }), [open, close]);

  useEffect(() => {
    if (!spec || Platform.OS !== "web" || !dom.addEventListener) return;
    // Capture phase: Paseo's own shortcut handling would otherwise swallow Escape first.
    const onKey = (event: { key: string; stopPropagation(): void }) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    dom.addEventListener("keydown", onKey, true);
    return () => dom.removeEventListener?.("keydown", onKey, true);
  }, [spec, close]);

  return (
    <MenuContext.Provider value={api}>
      <View ref={root} collapsable={false} style={{ flex: 1 }}>
        {children}
        {spec && !compact ? <Popover key={openId} colors={colors} spec={spec} origin={origin} onClose={close} /> : null}
      </View>
      {spec && compact ? (
        <Modal title={spec.title} open onOpenChange={(value) => !value && close()}>
          {spec.render ? (
            <Modal.Content scrollable={false} contentContainerStyle={{ padding: 0, flex: 1, minHeight: 360 }}>
              {spec.render(close)}
            </Modal.Content>
          ) : (
            <Modal.Content contentContainerStyle={{ padding: 8, gap: 0 }}>
              <MenuEntries colors={colors} entries={spec.entries} compact onClose={close} />
            </Modal.Content>
          )}
        </Modal>
      ) : null}
    </MenuContext.Provider>
  );
}

function Popover({ colors, spec, origin, onClose }: { colors: Colors; spec: MenuSpec; origin: LayoutRectangle; onClose(): void }) {
  const tokens = nativeTokens(colors);
  const t = useStrings(surfaceStrings);
  const [contentHeight, setContentHeight] = useState(0);
  const layout = computePopoverLayout({
    anchor: spec.anchor,
    origin,
    width: spec.width ?? 220,
    align: spec.align,
    contentHeight,
    maxHeight: spec.maxHeight,
  });
  const scrollViewportHeight = Math.max(0, layout.maxHeight - POPOVER_BORDER);
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000 }}>
      <Pressable accessibilityLabel={t("menus.close")} onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      <View
        accessibilityRole="menu"
        style={{
          position: "absolute",
          top: layout.top,
          left: layout.left,
          width: layout.width,
          maxHeight: layout.maxHeight,
          opacity: contentHeight ? 1 : 0,
          backgroundColor: colors.surface1,
          borderWidth: 1,
          borderColor: tokens.borderAccent,
          borderRadius: 8,
          overflow: "hidden",
          shadowColor: tokens.dark ? "rgba(0, 0, 0, 0.20)" : "rgba(0, 0, 0, 0.04)",
          shadowOffset: { width: 0, height: 4 },
          shadowRadius: tokens.dark ? 8 : 16,
          elevation: 8,
        }}
      >
        {spec.render ? (
          <View
            onLayout={(event) => {
              const next = Math.ceil(event.nativeEvent.layout.height);
              if (next > 0 && next !== contentHeight) setContentHeight(next);
            }}
            style={{
              height: Math.min(spec.maxHeight ?? scrollViewportHeight, scrollViewportHeight),
              minHeight: 0,
              flexShrink: 1,
            }}
          >
            {spec.render(onClose)}
          </View>
        ) : (
          <ScrollView
            bounces={false}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={layout.scrollable}
            style={{
              flexGrow: 0,
              flexShrink: 1,
              minHeight: 0,
              ...(layout.scrollable ? { height: scrollViewportHeight } : {}),
            }}
          >
            <View
              onLayout={(event) => {
                const next = Math.ceil(event.nativeEvent.layout.height);
                if (next > 0 && next !== contentHeight) setContentHeight(next);
              }}
              style={{ paddingVertical: 4 }}
            >
              <MenuEntries colors={colors} entries={spec.entries} compact={false} onClose={onClose} />
            </View>
          </ScrollView>
        )}
      </View>
    </View>
  );
}

export function MenuEntries({ colors, entries, compact, onClose }: { colors: Colors; entries: MenuEntry[]; compact: boolean; onClose(): void }) {
  const tokens = nativeTokens(colors);
  return (
    <>
      {entries.map((entry, index) =>
        entry.kind === "separator" ? (
          <View key={`sep-${index}`} style={{ height: 1, marginVertical: compact ? 8 : 4, marginHorizontal: compact ? 12 : 0, backgroundColor: compact ? colors.border : tokens.borderAccent }} />
        ) : entry.kind === "header" ? (
          <View
            key={`hdr-${index}`}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingHorizontal: compact ? 12 : 10,
              paddingVertical: 6,
            }}
          >
            {entry.leading ? <View style={{ flexShrink: 0 }}>{entry.leading}</View> : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ fontSize: ui(13), fontWeight: "600", color: colors.foreground }}>
                {entry.label}
              </Text>
              {entry.subtitle ? (
                <Text numberOfLines={1} style={{ fontSize: ui(11.5), color: colors.foregroundMuted }}>
                  {entry.subtitle}
                </Text>
              ) : null}
            </View>
          </View>
        ) : entry.kind === "swatches" ? (
          <MenuSwatchesRow key={`swatches-${entry.label}-${index}`} colors={colors} entry={entry} compact={compact} onClose={onClose} />
        ) : (
          <MenuRow key={`${entry.label}-${index}`} colors={colors} entry={entry} compact={compact} onClose={onClose} />
        ),
      )}
    </>
  );
}

function MenuSwatchesRow({
  colors,
  entry,
  compact,
  onClose,
}: {
  colors: Colors;
  entry: Extract<MenuEntry, { kind: "swatches" }>;
  compact: boolean;
  onClose(): void;
}) {
  const tokens = nativeTokens(colors);
  const dotSize = compact ? 24 : 18;
  const idleBorder = tokens.dark ? "rgba(255, 255, 255, 0.24)" : "rgba(0, 0, 0, 0.22)";
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: compact ? 10 : 8,
        minHeight: compact ? 48 : 30,
        marginHorizontal: 4,
        paddingHorizontal: compact ? 12 : 8,
        paddingVertical: 4,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: compact ? 12 : 8, flexShrink: 1, minWidth: 0 }}>
        {entry.icon ? (
          <View style={{ width: compact ? 20 : 16, alignItems: "center", justifyContent: "center" }}>
            <Icon name={entry.icon} size={compact ? 18 : 14} color={colors.foregroundMuted} />
          </View>
        ) : null}
        <Text numberOfLines={1} style={{ fontSize: ui(compact ? 16 : 14), lineHeight: compact ? 22 : 18, color: colors.foreground }}>
          {entry.label}
        </Text>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: compact ? 8 : 5, flexShrink: 0 }}>
        {entry.options.map((opt) => {
          const active = entry.value === opt.id;
          return (
            <Pressable
              key={opt.id}
              accessibilityRole="button"
              accessibilityLabel={opt.label}
              accessibilityState={{ selected: active }}
              {...tooltip(opt.label)}
              onPress={() => {
                entry.onChoose(active ? null : opt.id);
                onClose();
              }}
              style={({ pressed }) => ({
                width: dotSize,
                height: dotSize,
                borderRadius: dotSize / 2,
                backgroundColor: opt.color,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: active ? 2 : 1,
                borderColor: active ? colors.foreground : idleBorder,
                opacity: pressed ? 0.78 : 1,
              })}
            >
              {active ? <Icon name="Check" size={compact ? 12 : 10} color="#ffffff" /> : null}
            </Pressable>
          );
        })}

        {entry.value ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={entry.clearLabel ?? "Clear"}
            {...tooltip(entry.clearLabel ?? "Clear")}
            onPress={() => {
              entry.onChoose(null);
              onClose();
            }}
            style={({ pressed }) => ({
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              backgroundColor: pressed ? colors.surface2 : colors.surface0,
              borderWidth: 1,
              borderColor: colors.border,
              alignItems: "center",
              justifyContent: "center",
            })}
          >
            <Icon name="X" size={compact ? 12 : 10} color={colors.foregroundMuted} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function MenuRow({ colors, entry, compact, onClose }: { colors: Colors; entry: Extract<MenuEntry, { kind?: "item" }>; compact: boolean; onClose(): void }) {
  const { hovered, hoverProps } = useHover();
  const [pending, setPending] = useState(false);
  const tint = entry.destructive ? colors.statusDanger : colors.foreground;
  const select = () => {
    const result = entry.onSelect();
    if (entry.pendingLabel && result && typeof (result as Promise<void>).then === "function") {
      setPending(true);
      void (result as Promise<void>).finally(() => {
        setPending(false);
        onClose();
      });
    } else onClose();
  };
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={entry.label}
      accessibilityState={{ disabled: !!entry.disabled || pending, selected: entry.selected }}
      disabled={entry.disabled || pending}
      onPress={select}
      {...hoverProps}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: compact ? 12 : 8,
        minHeight: compact ? 48 : 28,
        marginHorizontal: 4,
        paddingHorizontal: compact ? 12 : 8,
        paddingVertical: 4,
        borderWidth: 1,
        borderColor: "transparent",
        borderRadius: 6,
        backgroundColor: hovered || pressed ? colors.surface2 : "transparent",
        opacity: entry.disabled ? 0.5 : 1,
      })}
    >
      {entry.icon || entry.leading || pending ? (
        <View style={{ width: compact ? 20 : 16, alignItems: "center", justifyContent: "center" }}>
          {pending ? <ActivityIndicator size="small" color={colors.foregroundMuted} /> : (entry.leading ?? <Icon name={entry.icon!} size={compact ? 18 : 14} color={entry.destructive ? colors.statusDanger : colors.foregroundMuted} />)}
        </View>
      ) : null}
      <Text numberOfLines={1} style={{ flexShrink: 1, minWidth: 0, fontSize: ui(compact ? 16 : 14), lineHeight: compact ? 22 : 18, color: tint }}>
        {pending && entry.pendingLabel ? entry.pendingLabel : entry.label}
      </Text>
      {!pending && entry.trailing ? (
        <Text numberOfLines={1} style={{ marginLeft: "auto", flexShrink: 1, maxWidth: "55%", fontSize: ui(compact ? 14 : 12), color: colors.foregroundMuted }}>
          {entry.trailing}
        </Text>
      ) : null}
      {entry.selected ? (
        <View style={{ marginLeft: !pending && entry.trailing ? 0 : "auto", width: 16, flexShrink: 0, alignItems: "center", justifyContent: "center" }}>
          <Icon name="Check" size={16} color={colors.foregroundMuted} />
        </View>
      ) : null}
    </Pressable>
  );
}
