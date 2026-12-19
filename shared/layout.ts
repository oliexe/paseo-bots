// Column widths from Paseo's desktop layout (stores/panel-store/state.ts,
// components/explorer-sidebar-layout.ts, components/desktop-sidebar-layout.ts).
export const LIST_WIDTH = { default: 320, min: 200, max: 600 };
const PANEL_WIDTH = { default: 320, min: 240 };
/** The centre column never gets narrower than this while space allows. */
export const CENTER_MIN_WIDTH = 400;

/**
 * Below this width the Bots screen stacks its levels (list, chat, settings) one per page,
 * like Paseo's own screens on phones. A foldable or a portrait tablet keeps Paseo's
 * sidebar beside the screen and leaves the plugin 500-560pt, too narrow for columns.
 */
export const STACKED_BELOW = 600;

/** One level per page: Paseo's compact layout, or a surface too narrow for the columns. */
export function isStacked(compact: boolean, width: number): boolean {
  return compact || (width > 0 && width < STACKED_BELOW);
}

/**
 * Whether the list should treat the device as touch: rows keep their actions visible
 * because there is no hover to reveal them. An iPad in the browser runs the wide web
 * layout but has a touch screen, so the screen's capability decides, not the layout.
 */
export function isTouchLayout(layout: { compact: boolean; platform: string }, touchScreen: boolean): boolean {
  return layout.compact || layout.platform !== "web" || touchScreen;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Fits the list and settings columns into `total`, keeping the chat at least
 * CENTER_MIN_WIDTH wide: the settings panel gives way first, then the list.
 */
export function fitColumns(total: number, list: number, panel: number | null): { list: number; panel: number | null };
export function fitColumns(total: number, list: null, panel: number | null): { list: null; panel: number | null };
export function fitColumns(total: number, list: number | null, panel: number | null): { list: number | null; panel: number | null };
export function fitColumns(total: number, list: number | null, panel: number | null): { list: number | null; panel: number | null } {
  if (list === null) {
    if (panel === null) return { list: null, panel: null };
    const panelWidth = Math.max(PANEL_WIDTH.min, panel);
    return { list: null, panel: Math.max(PANEL_WIDTH.min, Math.min(panelWidth, total - CENTER_MIN_WIDTH)) };
  }
  let listWidth = clamp(list, LIST_WIDTH.min, LIST_WIDTH.max);
  if (panel === null) {
    return { list: Math.max(LIST_WIDTH.min, Math.min(listWidth, total - CENTER_MIN_WIDTH)), panel: null };
  }
  let panelWidth = Math.max(PANEL_WIDTH.min, panel);
  const overflow = listWidth + panelWidth + CENTER_MIN_WIDTH - total;
  if (overflow > 0) {
    const fromPanel = Math.min(overflow, panelWidth - PANEL_WIDTH.min);
    panelWidth -= fromPanel;
    listWidth -= Math.min(overflow - fromPanel, listWidth - LIST_WIDTH.min);
  }
  return { list: listWidth, panel: panelWidth };
}
