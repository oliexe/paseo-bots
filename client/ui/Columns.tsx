import type { PluginTheme } from "@getpaseo/plugin";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Dimensions, Easing, PanResponder, Platform, View } from "react-native";
import { SIDEBAR_DRAG_MIN_DX } from "../../shared/layout";
import { useStrings } from "../i18n";
import { surfaceStrings } from "../i18n/surface";

// This plugin typechecks without the DOM library. Declare only what this module uses.
type PointerListener = (event: { clientX: number }) => void;
const win = globalThis as unknown as {
  addEventListener?: (type: "pointermove" | "pointerup" | "pointercancel", listener: PointerListener) => void;
  removeEventListener?: (type: "pointermove" | "pointerup" | "pointercancel", listener: PointerListener) => void;
};

export interface ResizeHandleProps {
  side: "left" | "right";
  width: number;
  touch?: boolean;
  colors?: Pick<PluginTheme["colors"], "border" | "accent" | "foregroundMuted">;
  onResize(width: number): void;
  onCommit(width: number): void;
  onDragStart?(): void;
  onDragEnd?(result: { startWidth: number; dx: number; cancelled: boolean }): void;
}

/**
 * Drag handle on a column edge. On non-touch web/desktop it spans the full height;
 * on touch screens (native foldables/tablets or touch web) it renders a drag-only,
 * chat-biased centered pill handle so quick taps and list scrolling never misfire.
 */
export function ResizeHandle({
  side,
  width,
  touch = false,
  colors,
  onResize,
  onCommit,
  onDragStart,
  onDragEnd,
}: ResizeHandleProps) {
  const latest = useRef(width);
  latest.current = width;
  const onResizeRef = useRef(onResize);
  const onCommitRef = useRef(onCommit);
  const onDragStartRef = useRef(onDragStart);
  const onDragEndRef = useRef(onDragEnd);
  onResizeRef.current = onResize;
  onCommitRef.current = onCommit;
  onDragStartRef.current = onDragStart;
  onDragEndRef.current = onDragEnd;
  const sideRef = useRef(side);
  sideRef.current = side;
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const t = useStrings(surfaceStrings);

  const isWeb = Platform.OS === "web";
  const showTouchPill = touch || !isWeb;
  const startWidthRef = useRef(width);

  const nativeResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_event, gesture) =>
        Math.abs(gesture.dx) >= SIDEBAR_DRAG_MIN_DX && Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderGrant: () => {
        startWidthRef.current = latest.current;
        setDragging(true);
        onDragStartRef.current?.();
      },
      onPanResponderMove: (_event, gesture) => {
        const signed = sideRef.current === "right" ? gesture.dx : -gesture.dx;
        onResizeRef.current(startWidthRef.current + signed);
      },
      onPanResponderRelease: (_event, gesture) => {
        setDragging(false);
        const signed = sideRef.current === "right" ? gesture.dx : -gesture.dx;
        if (onDragEndRef.current) {
          onDragEndRef.current({ startWidth: startWidthRef.current, dx: signed, cancelled: false });
        } else if (Math.abs(signed) >= SIDEBAR_DRAG_MIN_DX) {
          onCommitRef.current(latest.current);
        }
      },
      onPanResponderTerminate: () => {
        setDragging(false);
        onDragEndRef.current?.({ startWidth: startWidthRef.current, dx: 0, cancelled: true });
      },
    }),
  ).current;

  const beginWebDrag = (event: { nativeEvent: { clientX?: number; pageX?: number } }) => {
    const startX = event.nativeEvent.clientX ?? event.nativeEvent.pageX ?? 0;
    const startWidth = latest.current;
    let moved = false;
    let lastSigned = 0;

    const cleanup = () => {
      win.removeEventListener?.("pointermove", move);
      win.removeEventListener?.("pointerup", up);
      win.removeEventListener?.("pointercancel", cancel);
    };

    const move: PointerListener = (next) => {
      const signed = (sideRef.current === "right" ? 1 : -1) * (next.clientX - startX);
      lastSigned = signed;
      if (!moved && Math.abs(signed) < SIDEBAR_DRAG_MIN_DX) return;
      if (!moved) {
        moved = true;
        setDragging(true);
        onDragStartRef.current?.();
      }
      onResizeRef.current(startWidth + signed);
    };

    const finish = (cancelled: boolean) => {
      cleanup();
      if (!moved) return;
      setDragging(false);
      if (onDragEndRef.current) {
        onDragEndRef.current({ startWidth, dx: cancelled ? 0 : lastSigned, cancelled });
      } else if (!cancelled) {
        onCommitRef.current(latest.current);
      }
    };

    const up: PointerListener = () => finish(false);
    const cancel: PointerListener = () => finish(true);
    win.addEventListener?.("pointermove", move);
    win.addEventListener?.("pointerup", up);
    win.addEventListener?.("pointercancel", cancel);
  };

  if (showTouchPill) {
    if (isWeb && !win.addEventListener) return null;
    const pillColor = dragging
      ? colors?.accent ?? "#3b82f6"
      : colors?.foregroundMuted ?? "#71717a";
    const pillProps = isWeb
      ? {
          onPointerDown: beginWebDrag,
          style: [
            {
              position: "absolute" as const,
              top: "50%" as const,
              marginTop: -48,
              height: 96,
              width: 44,
              zIndex: 20,
              justifyContent: "center" as const,
              alignItems: side === "right" ? ("flex-start" as const) : ("flex-end" as const),
              paddingLeft: side === "right" ? 6 : 0,
              paddingRight: side === "left" ? 6 : 0,
              ...(side === "right" ? { right: -40 } : { left: -40 }),
            },
            { cursor: "col-resize", touchAction: "none" } as object,
          ],
        }
      : {
          ...nativeResponder.panHandlers,
          style: {
            position: "absolute" as const,
            top: "50%" as const,
            marginTop: -48,
            height: 96,
            width: 44,
            zIndex: 20,
            justifyContent: "center" as const,
            alignItems: side === "right" ? ("flex-start" as const) : ("flex-end" as const),
            paddingLeft: side === "right" ? 6 : 0,
            paddingRight: side === "left" ? 6 : 0,
            ...(side === "right" ? { right: -40 } : { left: -40 }),
          },
        };

    return (
      <View
        testID="bots-resize-pill"
        accessibilityRole="adjustable"
        accessibilityLabel={t("ui.resize")}
        {...pillProps}
      >
        <View
          pointerEvents="none"
          style={{
            width: dragging ? 5 : 4,
            height: dragging ? 60 : 44,
            borderRadius: 999,
            backgroundColor: pillColor,
            opacity: dragging ? 1 : 0.45,
          }}
        />
      </View>
    );
  }

  if (!isWeb || !win.addEventListener) return null;

  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel={t("ui.resize")}
      onPointerDown={beginWebDrag}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      style={[
        {
          position: "absolute",
          top: 0,
          bottom: 0,
          width: 10,
          zIndex: 10,
          alignItems: "center",
          [side]: -5,
        },
        { cursor: "col-resize", touchAction: "none" } as object,
      ]}
    >
      {hovered || dragging ? (
        <View
          pointerEvents="none"
          style={{
            width: 2,
            flex: 1,
            backgroundColor: colors?.accent ?? "#3b82f6",
            opacity: dragging ? 0.9 : 0.55,
          }}
        />
      ) : null}
    </View>
  );
}

const native = Platform.OS !== "web";

/** Open slide-overs, innermost last: only the top one answers a swipe. */
const layers: object[] = [];

/**
 * A full-width level sliding in from the right on phones over the level it came from,
 * like Paseo's mobile panels (mobile-panels/presentation.tsx). Swiping right follows the
 * finger with Paseo's rules (gestures.ts, gesture-intent.ts): 15pt of mostly-horizontal
 * travel starts it, a third of the width or 500pt/s finishes it. The top level claims the
 * swipe before its buttons can, so it works from anywhere on the level. A finished swipe
 * steps back inside the level when `onBack` handles it (a settings page back to the
 * list), otherwise the level slides away and closes.
 */
export function SlideOver({ onClose, onBack, children }: { onClose(): void; onBack?: () => boolean; children: ReactNode }) {
  const width = Dimensions.get("window").width;
  const offset = useRef(new Animated.Value(width)).current;
  const [closing, setClosing] = useState(false);
  const handlers = useRef({ onClose, onBack });
  handlers.current = { onClose, onBack };
  const layer = useRef({}).current;

  useEffect(() => {
    layers.push(layer);
    Animated.timing(offset, { toValue: 0, duration: 250, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
    return () => void layers.splice(layers.indexOf(layer), 1);
  }, [offset, layer]);

  const settle = () => Animated.spring(offset, { toValue: 0, useNativeDriver: native, bounciness: 0 }).start();
  const dismiss = () => {
    if (closing) return;
    setClosing(true);
    Animated.timing(offset, { toValue: width, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: native }).start(() => handlers.current.onClose());
  };
  const finish = useRef(dismiss);
  finish.current = () => {
    if (handlers.current.onBack?.()) settle();
    else dismiss();
  };

  const responder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_event, gesture) => layers[layers.length - 1] === layer && gesture.dx >= 15 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderMove: (_event, gesture) => offset.setValue(Math.max(0, gesture.dx)),
      onPanResponderRelease: (_event, gesture) => (gesture.dx > width / 3 || gesture.vx > 0.5 ? finish.current() : settle()),
      onPanResponderTerminate: settle,
    }),
  ).current;

  return (
    <Animated.View {...responder.panHandlers} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, transform: [{ translateX: offset }] }}>
      {children}
    </Animated.View>
  );
}
