// Client-only cache of the last measured BotsSurface width for the current viewport.
// Prevents a 1-frame blank flash when host navigation mounts a fresh BotsSurface route
// at the same viewport size, while still waiting for onLayout on cold start or resize.

let cached: { width: number; viewport: number } | null = null;

/** Last measured surface width for the same positive viewport width, or 0 when unmeasured/resized/unknown. */
export function readCachedSurfaceWidth(viewport: number | null): number {
  if (!cached || viewport === null || !Number.isFinite(viewport) || viewport <= 0) return 0;
  return cached.viewport === viewport ? cached.width : 0;
}

/** Records a positive measured surface width alongside the current positive viewport width. */
export function rememberSurfaceWidth(width: number, viewport: number | null): void {
  if (!Number.isFinite(width) || width <= 0) return;
  if (viewport === null || !Number.isFinite(viewport) || viewport <= 0) return;
  cached = { width, viewport };
}
