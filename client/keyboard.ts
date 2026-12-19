import { useEffect, useState } from "react";
import { Dimensions, Keyboard, LayoutAnimation, Platform, TurboModuleRegistry, NativeModules, type KeyboardEvent } from "react-native";

/** Paseo's keyboard shift (keyboard/shift/internal/policy.ts): iOS heights below this are the predictive bar alone. */
const IOS_KEYBOARD_MIN_HEIGHT = 120;

/** Keyboard height from an iOS frame event: 0 when the frame is off screen (hidden or undocked below the fold) or only the accessory bar. */
export function iosKeyboardHeight(event: Pick<KeyboardEvent, "endCoordinates">, screenHeight: number): number {
  const { height, screenY } = event.endCoordinates;
  if (!(height > 0) || (Number.isFinite(screenY) && screenY >= screenHeight)) return 0;
  return height < IOS_KEYBOARD_MIN_HEIGHT ? 0 : height;
}

type AndroidFrame = { height: number; screenY?: number };

/** The part of the docked keyboard that still overlaps the app window. */
export function androidKeyboardHeight({ height, screenY }: AndroidFrame, screenHeight: number, windowHeight: number, bottomInset: number): number {
  if (!(height > 0)) return 0;
  // RN Android subtracts the navigation bar from IME height. The frame top
  // tells us whether it is already included, even without safe-area metrics.
  const covered = screenY !== undefined && screenY > 0 ? screenHeight - screenY : height + bottomInset;
  const windowGap = Math.max(0, screenHeight - windowHeight);
  // A resized window may already avoid the IME. A smaller gap can include
  // the status bar too, so only count the bottom bar against the overlap.
  const bottomBar = Math.max(bottomInset, covered - height);
  const excluded = windowGap >= height ? windowGap : Math.min(windowGap, bottomBar);
  return Math.max(0, covered - excluded);
}

/**
 * Whether the keyboard is open and how far to lift the composer. These
 * differ when Android has already resized the window around the keyboard.
 *
 * Plugin surfaces get no keyboard handling from the host, and Paseo's app runs
 * edge-to-edge under react-native-keyboard-controller, so the window doesn't
 * resize on Android either. Mirrors Paseo's shift: on iOS it follows every frame
 * change (keyboardWillChangeFrame, so accessory bars and split keyboards track),
 * treats heights under 120 as no keyboard, and animates with the keyboard's own
 * curve; Android only reports after the fact, so the jump is eased instead.
 */
export function useKeyboardHeight() {
  const [keyboard, setKeyboard] = useState({ height: 0, open: false });
  useEffect(() => {
    if (Platform.OS === "web") return;
    const ios = Platform.OS === "ios";
    let current = keyboard;
    const apply = (height: number, duration?: number, open = height > 0) => {
      if (height === current.height && open === current.open) return;
      current = { height, open };
      if (ios) {
        LayoutAnimation.configureNext(LayoutAnimation.create(duration || 250, LayoutAnimation.Types.keyboard, LayoutAnimation.Properties.opacity));
      } else {
        LayoutAnimation.configureNext(LayoutAnimation.create(duration || 200, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
      }
      setKeyboard(current);
    };
    if (ios) {
      const frame = Keyboard.addListener("keyboardWillChangeFrame", (event) => apply(iosKeyboardHeight(event, Dimensions.get("screen").height), event.duration));
      const hide = Keyboard.addListener("keyboardWillHide", (event) => apply(0, event.duration));
      return () => { frame.remove(); hide.remove(); };
    }

    // Android guarantees show/hide only. Keep the latest reported frame for
    // window changes, including a keyboard already open when the chat mounts.
    let frame = Keyboard.metrics();
    let frameScreenHeight = Dimensions.get("screen").height;
    const update = () => {
      if (!frame) return;
      const screenHeight = Dimensions.get("screen").height;
      // A fold can move the bottom edge without a new keyboard event.
      const coordinates = screenHeight === frameScreenHeight ? frame : { height: frame.height };
      const height = androidKeyboardHeight(coordinates, screenHeight, Dimensions.get("window").height, homeIndicatorInset());
      apply(height, undefined, frame.height > 0);
    };
    const onFrame = ({ endCoordinates }: KeyboardEvent) => {
      frame = endCoordinates;
      frameScreenHeight = Dimensions.get("screen").height;
      update();
    };
    update();
    const subscriptions = [
      Keyboard.addListener("keyboardDidShow", onFrame),
      Keyboard.addListener("keyboardDidChangeFrame", onFrame),
      Keyboard.addListener("keyboardDidHide", () => { frame = undefined; apply(0); }),
      Dimensions.addEventListener("change", update),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);
  return keyboard;
}

// ---------------------------------------------------------------- safe area

type SafeAreaModule = { getConstants?: () => { initialWindowMetrics?: { insets?: { bottom?: number } } | null } };
let initialBottomInset: number | null | undefined;

/** The host's own safe-area insets (react-native-safe-area-context's startup metrics), when its module is reachable. */
function readInitialBottomInset(): number | null {
  if (initialBottomInset !== undefined) return initialBottomInset;
  initialBottomInset = null;
  try {
    const module =
      (TurboModuleRegistry.get("RNCSafeAreaContext") as SafeAreaModule | null) ?? (NativeModules.RNCSafeAreaContext as SafeAreaModule | undefined);
    const bottom = module?.getConstants?.().initialWindowMetrics?.insets?.bottom;
    if (typeof bottom === "number" && Number.isFinite(bottom) && bottom >= 0) initialBottomInset = bottom;
  } catch {
    // Not available to plugins on this build.
  }
  return initialBottomInset;
}

/**
 * Bottom safe-area inset below the composer while the keyboard is closed. Paseo's
 * dock pads `insets.bottom` (composer/dock/index.native.tsx). Plugins get no insets
 * API, so this reads the app's startup metrics and otherwise infers the iPhone home
 * indicator from the screen (every iPhone with one is at least 812pt tall).
 */
export function homeIndicatorInset(): number {
  if (Platform.OS === "web") return 0;
  const { width, height } = Dimensions.get("screen");
  const landscape = width > height;
  const measured = readInitialBottomInset();
  if (Platform.OS === "ios") {
    const pad = (Platform as { isPad?: boolean }).isPad === true;
    const portrait = measured ?? (!pad && Math.max(width, height) >= 812 ? 34 : 0);
    // iOS shrinks the home-indicator inset to 21 in landscape.
    return landscape && portrait > 0 ? Math.min(portrait, 21) : portrait;
  }
  return measured ?? 0;
}
