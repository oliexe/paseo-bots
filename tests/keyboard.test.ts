import { describe, expect, it, vi } from "vitest";
import { androidKeyboardHeight, iosKeyboardHeight } from "../client/keyboard";

vi.mock("react-native", () => ({}));

describe("Android keyboard overlap", () => {
  it("counts the navigation bar once on edge-to-edge frames as the keyboard grows", () => {
    expect(androidKeyboardHeight({ height: 300, screenY: 552 }, 900, 900, 48)).toBe(348);
    expect(androidKeyboardHeight({ height: 380, screenY: 520 }, 900, 900, 48)).toBe(380);
  });

  it("excludes only space already outside the window, even with a status bar", () => {
    const frame = { height: 300, screenY: 552 };
    expect(androidKeyboardHeight(frame, 900, 828, 48)).toBe(300);
    expect(androidKeyboardHeight(frame, 900, 552, 48)).toBe(0);
  });

  it("uses the bottom inset until a new frame arrives after folding", () => {
    expect(androidKeyboardHeight({ height: 260 }, 760, 760, 24)).toBe(284);
  });
});

describe("iOS keyboard frames", () => {
  it("ignores the predictive bar and off-screen frames but keeps the 120pt minimum", () => {
    const frame = (height: number, screenY: number) => ({ endCoordinates: { height, screenY, width: 390, screenX: 0 } });
    expect(iosKeyboardHeight(frame(119, 681), 800)).toBe(0);
    expect(iosKeyboardHeight(frame(120, 680), 800)).toBe(120);
    expect(iosKeyboardHeight(frame(300, 800), 800)).toBe(0);
  });
});
