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

/** A blob for `seed`; `paletteIndex` pins its colour (out-of-range values wrap). */
export function blobAvatar(seed: string, paletteIndex: number | null = null): { layers: AvatarLayer[] } {
  const next = rng(`${seed}:blob`);
  const automatic = Math.floor(next() * VIVID.length);
  const index = paletteIndex !== null && Number.isSafeInteger(paletteIndex) ? ((paletteIndex % VIVID.length) + VIVID.length) % VIVID.length : automatic;
  const tone = tones(index);
  const shape = BLOB_SHAPES[Math.floor(next() * BLOB_SHAPES.length)]!;
  const eyes = (["ovals", "ovals", "dashes", "dots"] as const)[Math.floor(next() * 4)]!;
  const { parts, face, span } = silhouette(shape, 7, 6, 86, 86);
  const layers: AvatarLayer[] = [];
  // Volume: a darker base under the body, the body nudged up and in, then a soft sheen.
  for (const part of parts) layers.push(fromPart(part, tone.deep, 0, 2.5));
  for (const part of parts) layers.push(fromPart(part, tone.shade));
  for (const part of parts) layers.push(fromPart(part, tone.body, -0.5, -2.5, 2.5));
  for (const part of parts) layers.push(fromPart(part, tone.light, -2, -5, 8, 0.4));
  const [fx, fy] = face;
  const sx = fx - span * 0.3;
  const sy = fy - span * 0.3;
  layers.push(layer(sx, sy, 10, 5.4, 2.7, tone.shine, -30, 0.9), layer(sx + 11.8, sy - 1.8, 3.6, 3.6, 1.8, tone.shine, 0, 0.85));
  for (const side of [-1, 1]) {
    const ex = fx + side * span * 0.15;
    if (eyes === "ovals") layers.push(layer(ex - 4, fy - 8, 8, 12.5, 4, EYE_WHITE));
    else if (eyes === "dashes") layers.push(layer(ex - 5, fy - 2, 10, 3.8, 1.9, EYE_WHITE));
    else layers.push(layer(ex - 3.4, fy - 4.4, 6.8, 6.8, 3.4, tone.ink));
  }
  return { layers: tilt(layers, Math.floor(next() * 13) - 6) };
}
