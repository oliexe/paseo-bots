import { describe, expect, it } from "vitest";
import { AVATAR_STYLE_OPTIONS, avatarStyle, smoothAvatar } from "../shared/avatar-options";
import { botSettings } from "../shared/bot";
import { PALETTE_COUNT, luminance } from "../shared/pixel";
import { makeBot } from "./helpers";
import { blobAvatar, BLOB_PALETTE_COUNT, FRAMELESS } from "../shared/blob-avatar";
import { newBot } from "../shared/templates";

describe("avatar styles", () => {
  it("preserves legacy pixel avatars and persists a chosen style", () => {
    const legacy = makeBot();
    expect(avatarStyle(legacy.avatar.style)).toBe("pixel");
    expect(avatarStyle("unknown-future-style")).toBe("pixel");
    for (const { value } of AVATAR_STYLE_OPTIONS) {
      const parsed = botSettings.schema.parse({ bots: [{ ...legacy, avatar: { ...legacy.avatar, style: value } }] });
      expect(parsed.bots[0]!.avatar.style).toBe(value);
    }
  });

  it("draws stable, distinct identities in each smooth style", () => {
    for (const style of ["modern", "orbital"] as const) {
      const first = smoothAvatar("inbox", style);
      expect(smoothAvatar("inbox", style)).toEqual(first);
      expect(smoothAvatar("research", style)).not.toEqual(first);
      expect(smoothAvatar("inbox", style, 3)).not.toEqual(smoothAvatar("inbox", style, 4));
      const identities = new Set(Array.from({ length: 50 }, (_, index) => JSON.stringify(smoothAvatar(String(index), style))));
      expect(identities.size).toBeGreaterThan(40);
    }
    expect(smoothAvatar("inbox", "modern")).not.toEqual(smoothAvatar("inbox", "orbital"));
  });

  it("keeps the drawing inside its frame and the face readable on a dark theme", () => {
    for (const style of ["modern", "orbital"] as const) {
      for (let seed = 0; seed < 80; seed++) {
        const light = smoothAvatar(String(seed), style, seed % PALETTE_COUNT);
        const dark = smoothAvatar(String(seed), style, seed % PALETTE_COUNT, true);
        expect(luminance(dark.background)).toBeLessThan(0.5);
        expect(dark.layers).toEqual(light.layers.map((layer) => layer.color === light.background ? { ...layer, color: dark.background } : layer));
        for (const layer of dark.layers) {
          expect(layer.x).toBeGreaterThanOrEqual(0);
          expect(layer.y).toBeGreaterThanOrEqual(0);
          expect(layer.x + layer.width).toBeLessThanOrEqual(100);
          expect(layer.y + layer.height).toBeLessThanOrEqual(100);
          expect(layer.color).toMatch(/^#[\da-f]{6}$/i);
        }
      }
    }
  });

  it("normalizes out-of-range palette indexes without losing the avatar", () => {
    expect(smoothAvatar("bot", "modern", -1)).toEqual(smoothAvatar("bot", "modern", PALETTE_COUNT - 1));
    expect(smoothAvatar("bot", "orbital", PALETTE_COUNT + 2)).toEqual(smoothAvatar("bot", "orbital", 2));
    expect(smoothAvatar("bot", "modern", NaN)).toEqual(smoothAvatar("bot", "modern"));
  });
});

describe("blob avatars", () => {
  it("is the style new bots start with, while older bots keep their pixel face", () => {
    expect(newBot("claude").avatar.style).toBe("blob");
    expect(avatarStyle(makeBot().avatar.style)).toBe("pixel");
    expect(AVATAR_STYLE_OPTIONS[0]!.value).toBe("blob");
  });

  it("has one vivid colour for each shared palette, and wraps pinned indexes", () => {
    expect(BLOB_PALETTE_COUNT).toBe(PALETTE_COUNT);
    expect(blobAvatar("bot", -1)).toEqual(blobAvatar("bot", PALETTE_COUNT - 1));
    expect(blobAvatar("bot", PALETTE_COUNT + 2)).toEqual(blobAvatar("bot", 2));
    expect(blobAvatar("bot", NaN)).toEqual(blobAvatar("bot"));
    expect(blobAvatar("bot", 3)).not.toEqual(blobAvatar("bot", 4));
  });

  it("draws stable, varied pictures in every blob style that stay inside the frame", () => {
    for (const [style, draw] of Object.entries(FRAMELESS)) {
    expect(AVATAR_STYLE_OPTIONS.some((option) => option.value === style)).toBe(true);
    expect(draw("inbox")).toEqual(draw("inbox"));
    expect(draw("inbox", 3)).not.toEqual(draw("inbox", 4));
    expect(draw("bot", PALETTE_COUNT + 2)).toEqual(draw("bot", 2));
    const identities = new Set(Array.from({ length: 60 }, (_, index) => JSON.stringify(draw(String(index)))));
    expect(identities.size).toBeGreaterThan(50);
    for (let seed = 0; seed < 200; seed++) {
      for (const layer of draw(String(seed)).layers) {
        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;
        // The exact half-extents of a rotated rounded rectangle.
        const angle = ((layer.rotation ?? 0) * Math.PI) / 180;
        const radius = Math.min(layer.radius, layer.width / 2, layer.height / 2);
        const [hw, hh] = [layer.width / 2 - radius, layer.height / 2 - radius];
        const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
        const reachX = hw * cos + hh * sin + radius;
        const reachY = hw * sin + hh * cos + radius;
        expect(cx - reachX).toBeGreaterThanOrEqual(0);
        expect(cy - reachY).toBeGreaterThanOrEqual(0);
        expect(cx + reachX).toBeLessThanOrEqual(100);
        expect(cy + reachY).toBeLessThanOrEqual(100);
        expect(layer.color).toMatch(/^#[\da-f]{6}$/i);
      }
    }
    }
  });

  it("keeps each style's drawing distinct for the same seed", () => {
    const drawings = Object.values(FRAMELESS).map((draw) => JSON.stringify(draw("same-seed")));
    expect(new Set(drawings).size).toBe(drawings.length);
  });
});
