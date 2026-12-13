// The "blob" avatar: one bold, softly shaded shape with a calm two-eye face and no frame.
// Like the other smooth styles it is drawn from rounded rectangles on a 100-unit canvas, so
// every client renders it with plain Views.
import type { AvatarLayer } from "./avatar-options";
import { hslToHex, rng, shiftHue } from "./pixel";

/** Saturated versions of the shared palettes, in the same order, so a pinned colour keeps its hue. */
const VIVID: readonly { h: number; s: number }[] = [
  { h: 150, s: 72 }, // mint
  { h: 22, s: 92 }, // peach
  { h: 258, s: 78 }, // lavender
  { h: 205, s: 86 }, // sky
  { h: 46, s: 92 }, // butter
  { h: 335, s: 82 }, // pink
  { h: 28, s: 70 }, // caramel
  { h: 220, s: 22 }, // cloud
  { h: 6, s: 86 }, // coral
  { h: 176, s: 70 }, // teal
  { h: 285, s: 66 }, // lilac
  { h: 215, s: 80 }, // blue
];
export const BLOB_PALETTE_COUNT = VIVID.length;

interface Tones {
  body: string;
  shade: string;
  deep: string;
  light: string;
  shine: string;
  ink: string;
}

function tones(index: number): Tones {
  const { h, s: base } = VIVID[index]!;
  // Full saturation keeps blobs vivid on light and dark themes; the grey "cloud" stays muted.
  const s = h === 220 ? base : Math.min(100, base + 14);
  const l = h === 46 ? 54 : h === 220 ? 60 : 56;
  return {
    body: hslToHex(h, s, l),
    shade: hslToHex(shiftHue(h, 250, 10), s, l - 10),
    deep: hslToHex(shiftHue(h, 250, 18), s * 0.9, l - 21),
    light: hslToHex(shiftHue(h, 55, 10), s, Math.min(l + 13, 82)),
    shine: hslToHex(shiftHue(h, 55, 14), s, 92),
    ink: hslToHex(shiftHue(h, 250, 30), 40, 14),
  };
}

export const BLOB_SHAPES = ["squircle", "circle", "diamond", "pebble", "capsule", "cloud", "hexagon", "cookie", "ghost"] as const;
type Shape = typeof BLOB_SHAPES[number];
type Part = readonly [x: number, y: number, width: number, height: number, radius: number, rotation?: number];

/** A silhouette as overlapping rounded rects in a box, with where the face goes and how wide it is. */
function silhouette(shape: Shape, x: number, y: number, w: number, h: number): { parts: Part[]; face: [number, number]; span: number } {
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (shape) {
    case "squircle":
      return { parts: [[x, y, w, h, w * 0.34]], face: [cx, cy + 2], span: w };
    case "circle":
      return { parts: [[x, y, w, h, w / 2]], face: [cx, cy + 2], span: w };
    case "diamond": {
      const side = w * 0.74;
      return { parts: [[cx - side / 2, cy - side / 2, side, side, side * 0.26, 45]], face: [cx, cy + 1], span: w * 0.8 };
    }
    case "pebble":
      return { parts: [[x - 2, y + h * 0.12, w + 4, h * 0.82, h * 0.41]], face: [cx, cy + 4], span: w };
    case "capsule":
      return { parts: [[x + w * 0.16, y, w * 0.68, h, w * 0.34]], face: [cx, cy - 4], span: w * 0.7 };
    case "cloud":
      return {
        parts: [
          [x, y + h * 0.36, w, h * 0.58, h * 0.29],
          [x + w * 0.06, y + h * 0.16, w * 0.46, w * 0.46, w * 0.23],
          [x + w * 0.38, y + h * 0.04, w * 0.52, w * 0.52, w * 0.26],
        ],
        face: [cx, cy + 8],
        span: w,
      };
    case "hexagon": {
      const side = w * 0.5;
      const tall = w * 0.86;
      return { parts: [0, 60, 120].map((rotation): Part => [cx - side / 2, cy - tall / 2, side, tall, side * 0.22, rotation]), face: [cx, cy + 2], span: w * 0.85 };
    }
    case "cookie": {
      const side = w * 0.78;
      return { parts: [[cx - side / 2, cy - side / 2, side, side, side * 0.24, 0], [cx - side / 2, cy - side / 2, side, side, side * 0.24, 45]], face: [cx, cy + 2], span: w * 0.85 };
    }
    case "ghost": {
      const inner = w - 4;
      return {
        parts: [
          [x + 2, y, inner, h * 0.86, inner / 2],
          [x + 2, y + h * 0.42, inner, h * 0.42, 6],
          ...[0, 1, 2, 3].map((i): Part => [x + 2 + (i * inner) / 4, y + h * 0.74, inner / 4, h * 0.24, inner / 8]),
        ],
        face: [cx, cy - 2],
        span: w,
      };
    }
  }
}

const layer = (x: number, y: number, width: number, height: number, radius: number, color: string, rotation?: number, opacity?: number): AvatarLayer => ({ x, y, width, height, radius, color, rotation, opacity });

function fromPart([x, y, width, height, radius, rotation]: Part, color: string, dx = 0, dy = 0, inset = 0, opacity?: number): AvatarLayer {
  return layer(x + dx + inset, y + dy + inset, width - inset * 2, height - inset * 2, Math.max(0, radius - inset), color, rotation, opacity);
}

/** Turns the whole drawing about the canvas centre; each layer also turns about its own. */
function tilt(layers: AvatarLayer[], degrees: number): AvatarLayer[] {
  if (!degrees) return layers;
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return layers.map((entry) => {
    const mx = entry.x + entry.width / 2 - 50;
    const my = entry.y + entry.height / 2 - 50;
    return { ...entry, x: 50 + mx * cos - my * sin - entry.width / 2, y: 50 + mx * sin + my * cos - entry.height / 2, rotation: (entry.rotation ?? 0) + degrees };
  });
}

const EYE_WHITE = "#fff9f0";

/** Volume: a darker base under the body, the body nudged up and in, then a soft sheen. */
function volume(parts: readonly Part[], tone: Tones): AvatarLayer[] {
  const layers: AvatarLayer[] = [];
  for (const part of parts) layers.push(fromPart(part, tone.deep, 0, 2.5));
  for (const part of parts) layers.push(fromPart(part, tone.shade));
  for (const part of parts) layers.push(fromPart(part, tone.body, -0.5, -2.5, 2.5));
  for (const part of parts) layers.push(fromPart(part, tone.light, -2, -5, 8, 0.4));
  return layers;
}

/** The little glint near the top left of a body. */
function glint(fx: number, fy: number, span: number, tone: Tones): AvatarLayer[] {
  const sx = fx - span * 0.3;
  const sy = fy - span * 0.3;
  return [layer(sx, sy, 10, 5.4, 2.7, tone.shine, -30, 0.9), layer(sx + 11.8, sy - 1.8, 3.6, 3.6, 1.8, tone.shine, 0, 0.85)];
}

type Eyes = "ovals" | "dashes" | "dots";
function eyePair(fx: number, fy: number, gap: number, eyes: Eyes, tone: Tones): AvatarLayer[] {
  return [-1, 1].map((side) => {
    const ex = fx + side * gap;
    if (eyes === "ovals") return layer(ex - 4, fy - 8, 8, 12.5, 4, EYE_WHITE);
    if (eyes === "dashes") return layer(ex - 5, fy - 2, 10, 3.8, 1.9, EYE_WHITE);
    return layer(ex - 3.4, fy - 4.4, 6.8, 6.8, 3.4, tone.ink);
  });
}

/** A seeded random source and the colour for one style of avatar. */
function start(seed: string, salt: string, paletteIndex: number | null): { next: () => number; tone: Tones } {
  const next = rng(`${seed}:${salt}`);
  const automatic = Math.floor(next() * VIVID.length);
  const index = paletteIndex !== null && Number.isSafeInteger(paletteIndex) ? ((paletteIndex % VIVID.length) + VIVID.length) % VIVID.length : automatic;
  return { next, tone: tones(index) };
}
const choose = <T,>(next: () => number, items: readonly T[]): T => items[Math.floor(next() * items.length)]!;

/** A blob for `seed`; `paletteIndex` pins its colour (out-of-range values wrap). */
export function blobAvatar(seed: string, paletteIndex: number | null = null): { layers: AvatarLayer[] } {
  const { next, tone } = start(seed, "blob", paletteIndex);
  const shape = BLOB_SHAPES[Math.floor(next() * BLOB_SHAPES.length)]!;
  const eyes = (["ovals", "ovals", "dashes", "dots"] as const)[Math.floor(next() * 4)]!;
  const { parts, face, span } = silhouette(shape, 7, 6, 86, 86);
  const [fx, fy] = face;
  const layers = [...volume(parts, tone), ...glint(fx, fy, span, tone), ...eyePair(fx, fy, span * 0.15, eyes, tone)];
  return { layers: tilt(layers, Math.floor(next() * 13) - 6) };
}

const LEAF = "#4cc95f";
const STEM = "#2f8a3e";

/** A blob with a leaf sprout or a little antenna on top. */
export function sproutAvatar(seed: string, paletteIndex: number | null = null): { layers: AvatarLayer[] } {
  const { next, tone } = start(seed, "sprout", paletteIndex);
  const shape = choose(next, ["circle", "squircle", "pebble", "cloud", "capsule"] as const);
  const eyes = choose(next, ["ovals", "ovals", "dots"] as const);
  const { parts, face, span } = silhouette(shape, 11, 22, 78, 74);
  const top = shape === "cloud" ? 25 : shape === "pebble" ? 31 : 23;
  const [fx, fy] = face;
  const extra: AvatarLayer[] = choose(next, ["leaf", "antenna"] as const) === "leaf"
    ? [layer(fx - 1.4, top - 14, 2.8, 16, 1.4, STEM), layer(fx - 15, top - 18, 15, 8, 4, LEAF, -28), layer(fx, top - 21, 15, 8, 4, LEAF, 28)]
    : [layer(fx - 1.4, top - 15, 2.8, 17, 1.4, tone.deep), layer(fx - 6, top - 22, 12, 12, 6, tone.light), layer(fx - 3, top - 20, 4, 4, 2, EYE_WHITE, 0, 0.8)];
  const layers = [...extra, ...volume(parts, tone), ...glint(fx, fy, span, tone), ...eyePair(fx, fy, span * 0.15, eyes, tone)];
  return { layers: tilt(layers, Math.floor(next() * 9) - 4) };
}

/** A bevelled blob, like a cut stone. */
export function gemAvatar(seed: string, paletteIndex: number | null = null): { layers: AvatarLayer[] } {
  const { next, tone } = start(seed, "gem", paletteIndex);
  const shape = choose(next, ["diamond", "squircle", "circle", "pebble"] as const);
  const eyes = choose(next, ["dots", "ovals"] as const);
  const { parts, face, span } = silhouette(shape, 8, 8, 84, 84);
  const layers: AvatarLayer[] = [...volume(parts, tone)];
  // Two bevels: a light ring, then a flat table of body colour.
  for (const part of parts) layers.push(fromPart(part, tone.light, 0, -1.5, 9, 0.75));
  for (const part of parts) layers.push(fromPart(part, tone.body, 0, -0.5, 15));
  const [fx, fy] = face;
  layers.push(...glint(fx, fy, span, tone), ...eyePair(fx, fy, span * 0.14, eyes, tone));
  return { layers: tilt(layers, Math.floor(next() * 9) - 4) };
}

/** A glossy slime on a little puddle. */
export function jellyAvatar(seed: string, paletteIndex: number | null = null): { layers: AvatarLayer[] } {
  const { next, tone } = start(seed, "jelly", paletteIndex);
  const wide = next() < 0.5;
  const [x, w] = wide ? [12, 76] : [18, 64];
  const layers: AvatarLayer[] = [layer(6, 78, 88, 14, 7, tone.deep, 0, 0.9), layer(8, 76, 84, 12, 6, tone.shade)];
  const top = choose(next, [10, 16, 22] as const);
  const parts: Part[] = [[x, top, w, 86 - top, w / 2], [x - 6, 50, w + 12, 36, 18]];
  layers.push(...volume(parts, tone));
  for (const dx of wide ? [-26, 22] : [-20, 18]) layers.push(layer(50 + dx - 4.5, 80, 9, 9, 4.5, tone.body));
  layers.push(layer(x + 8, top + 10, 7, 22, 3.5, tone.shine, 18, 0.75), layer(x + 7, top + 36, 4, 4, 2, tone.shine, 0, 0.7));
  layers.push(...eyePair(50, 52, wide ? 12 : 10, choose(next, ["ovals", "ovals", "dashes"] as const), tone));
  return { layers: tilt(layers, Math.floor(next() * 7) - 3) };
}

const GLOWS = ["#7cf5d6", "#9fe8ff", "#ffe27a", "#ffffff"] as const;

/** A blob with a dark robot visor and glowing eyes. */
export function visorAvatar(seed: string, paletteIndex: number | null = null): { layers: AvatarLayer[] } {
  const { next, tone } = start(seed, "visor", paletteIndex);
  const shape = choose(next, ["squircle", "circle", "pebble", "capsule", "ghost"] as const);
  const glow = choose(next, GLOWS);
  const eyes = choose(next, ["dots", "bars", "line"] as const);
  const { parts, face, span } = silhouette(shape, 7, 6, 86, 86);
  const [fx, fy] = face;
  const width = Math.min(span * 0.72, 56);
  const layers: AvatarLayer[] = [...volume(parts, tone), ...glint(fx, fy - 6, span, tone)];
  layers.push(layer(fx - width / 2, fy - 10, width, 20, 10, tone.ink, 0, 0.92), layer(fx - width / 2 + 5, fy - 8, width * 0.4, 3.5, 1.75, EYE_WHITE, 0, 0.16));
  if (eyes === "line") layers.push(layer(fx - width * 0.32, fy - 1.8, width * 0.64, 3.6, 1.8, glow));
  else for (const side of [-1, 1]) {
    const ex = fx + side * width * 0.22;
    layers.push(eyes === "dots" ? layer(ex - 3.5, fy - 3.5, 7, 7, 3.5, glow) : layer(ex - 2.5, fy - 5, 5, 10, 2.5, glow));
  }
  return { layers: tilt(layers, Math.floor(next() * 9) - 4) };
}

/** A blob with a lighter face patch and small dark eyes. */
export function patchAvatar(seed: string, paletteIndex: number | null = null): { layers: AvatarLayer[] } {
  const { next, tone } = start(seed, "patch", paletteIndex);
  const shape = choose(next, ["circle", "squircle", "pebble", "capsule", "ghost", "cloud"] as const);
  const { parts, face, span } = silhouette(shape, 7, 6, 86, 86);
  const [fx, fy] = face;
  const pw = Math.min(span * 0.6, 48);
  const ph = pw * 0.78;
  const layers: AvatarLayer[] = [...volume(parts, tone), layer(fx - pw / 2, fy - ph * 0.42, pw, ph, ph / 2, tone.shine, 0, 0.95), ...glint(fx, fy - 4, span, tone)];
  layers.push(...eyePair(fx, fy, pw * 0.2, "dots", tone));
  if (next() < 0.5) layers.push(layer(fx - 2.5, fy + 7, 5, 3, 1.5, tone.ink));
  return { layers: tilt(layers, Math.floor(next() * 11) - 5) };
}

/** The frameless styles, each drawn by its function. */
export const FRAMELESS = { blob: blobAvatar, sprout: sproutAvatar, gem: gemAvatar, jelly: jellyAvatar, visor: visorAvatar, patch: patchAvatar } as const;
export type FramelessStyle = keyof typeof FRAMELESS;
