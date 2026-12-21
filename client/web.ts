import { Platform } from "react-native";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from "react-native";

// Web-only DOM helpers for the composer and avatars: file picking, clipboard images, drag and
// drop, picture scaling, textarea measuring and focus. Pickers are no-ops off the web.
// This plugin typechecks without the DOM library. Declare only what this module uses.

interface DomFile {
  name: string;
  type: string;
  size: number;
}
interface DomStyle {
  [property: string]: string | undefined;
}
interface DomInput {
  type: string;
  multiple: boolean;
  accept: string;
  style: { display: string };
  files: ArrayLike<DomFile> | null;
  onchange: (() => void) | null;
  addEventListener(type: "cancel", listener: () => void): void;
  click(): void;
  remove(): void;
}
interface DomTextArea {
  value: string;
  rows: number;
  readOnly: boolean;
  scrollHeight: number;
  style: DomStyle;
  setAttribute(name: string, value: string): void;
  remove(): void;
}
interface DomDiv {
  textContent: string;
  offsetWidth: number;
  offsetHeight: number;
  appendChild(node: DomDiv): void;
  style: DomStyle;
  innerHTML: string;
  setAttribute(name: string, value: string): void;
  remove(): void;
}
interface DataTransferLike {
  types?: ArrayLike<string>;
  files?: ArrayLike<DomFile>;
  items?: ArrayLike<{ kind: string; type: string; getAsFile(): DomFile | null }>;
  dropEffect?: string;
}
interface DomEvent {
  preventDefault(): void;
  stopPropagation(): void;
  clipboardData?: DataTransferLike | null;
  dataTransfer?: DataTransferLike | null;
}
/** A DOM element as far as this module is concerned. */
export interface DomElement {
  clientWidth: number;
  parentElement?: DomElement | null;
  addEventListener(type: string, listener: (event: DomEvent) => void): void;
  removeEventListener(type: string, listener: (event: DomEvent) => void): void;
  appendChild?(node: unknown): void;
  focus?(): void;
  setSelectionRange?(start: number, end: number): void;
}
interface DomImage {
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  decode(): Promise<void>;
}
interface DomStyleNode {
  id: string;
  textContent: string | null;
}
interface DomCanvas {
  width: number;
  height: number;
  getContext(type: "2d"): { imageSmoothingQuality: string; drawImage(image: DomImage, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void } | null;
  toDataURL(type: string, quality: number): string;
}
declare const document: {
  createElement(tag: "input"): DomInput;
  createElement(tag: "textarea"): DomTextArea;
  createElement(tag: "div"): DomDiv;
  createElement(tag: "img"): DomImage;
  createElement(tag: "canvas"): DomCanvas;
  createElement(tag: "style"): DomStyleNode;
  getElementById(id: string): DomStyleNode | null;
  body: { appendChild(node: unknown): void; style?: DomStyle };
  head: { appendChild(node: DomStyleNode): void } | null;
  activeElement: unknown;
  visibilityState: string;
  addEventListener(type: string, listener: (event: TooltipEvent) => void, capture: boolean): void;
  removeEventListener(type: string, listener: (event: TooltipEvent) => void, capture: boolean): void;
};
declare const window: EventTarget & { innerWidth: number; innerHeight: number; getComputedStyle(element: unknown): DomStyle; matchMedia?(query: string): { matches: boolean } };
declare const localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void } | undefined;
declare class FileReader {
  result: string | null;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  readAsDataURL(file: DomFile): void;
}

const web = Platform.OS === "web";

interface WebListNode {
  scrollHeight: number;
  clientHeight?: number;
  firstElementChild: unknown;
  scroll(options: { top: number; behavior: "smooth" | "instant" }): void;
}
type WebList = { getScrollableNode(): unknown } | null;

/** Use the browser's measured end, including a footer still being laid out. */
export function scrollWebListToEnd(list: WebList, animated = false): void {
  if (!web || !list) return;
  const node = list.getScrollableNode() as WebListNode | null;
  // React Native Web replaces node.scrollTo with its {y, animated} API.
  node?.scroll({ top: node.scrollHeight, behavior: animated ? "smooth" : "instant" });
}

export function watchWebListSize(list: WebList, changed: () => void): () => void {
  if (!web || !list) return () => {};
  const node = list.getScrollableNode() as WebListNode | null;
  if (!node) return () => {};
  changed();
  if (!ResizeObserverCtor) return () => {};
  const globals = globalThis as {
    requestAnimationFrame?: (callback: () => void) => number;
    cancelAnimationFrame?: (id: number) => void;
  };
  const raf = globals.requestAnimationFrame;
  const caf = globals.cancelAnimationFrame;
  let disposed = false;
  let frame: number | null = null;
  const schedule = () => {
    if (disposed) return;
    if (typeof raf !== "function") {
      changed();
      return;
    }
    if (frame !== null) return;
    frame = raf(() => {
      frame = null;
      if (!disposed) changed();
    });
  };
  const observer = new ResizeObserverCtor(schedule);
  observer.observe(node);
  if (node.firstElementChild) observer.observe(node.firstElementChild);
  return () => {
    disposed = true;
    if (frame !== null && typeof caf === "function") caf(frame);
    frame = null;
    observer.disconnect();
  };
}

/**
 * Align a forward web list at the bottom and keep pulling it down across initial
 * layout measurements until height settles for `frames` consecutive rAF ticks (or
 * `maxWaitMs` elapses), so the UI can stay hidden until landed at the end.
 */
export function settleWebListAtEnd(
  list: WebList,
  onSettled: () => void,
  options?: { frames?: number; maxWaitMs?: number },
): () => void {
  const frames = options?.frames ?? 2;
  const maxWaitMs = options?.maxWaitMs ?? 200;
  if (!web || !list) {
    onSettled();
    return () => {};
  }
  const node = list.getScrollableNode() as WebListNode | null;
  if (!node) {
    onSettled();
    return () => {};
  }
  node.scroll({ top: node.scrollHeight, behavior: "instant" });
  const globals = globalThis as {
    requestAnimationFrame?: (callback: () => void) => number;
    cancelAnimationFrame?: (id: number) => void;
  };
  const raf = globals.requestAnimationFrame;
  const caf = globals.cancelAnimationFrame;
  if (typeof raf !== "function") {
    onSettled();
    return () => {};
  }
  let disposed = false;
  let settled = false;
  let rafId: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastHeight = node.scrollHeight;
  let lastViewport = node.clientHeight ?? 0;
  let stableFrames = 0;

  let observer: ResizeObserverLike | null = null;
  const cleanup = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (rafId !== null && typeof caf === "function") {
      caf(rafId);
      rafId = null;
    }
    observer?.disconnect();
  };

  const finish = () => {
    if (settled || disposed) return;
    settled = true;
    cleanup();
    node.scroll({ top: node.scrollHeight, behavior: "instant" });
    onSettled();
  };

  observer = ResizeObserverCtor
    ? new ResizeObserverCtor(() => {
        if (disposed || settled) return;
        const height = node.scrollHeight;
        const viewport = node.clientHeight ?? 0;
        if (height !== lastHeight || viewport !== lastViewport) {
          lastHeight = height;
          lastViewport = viewport;
          stableFrames = 0;
        }
        node.scroll({ top: height, behavior: "instant" });
      })
    : null;
  observer?.observe(node);
  if (node.firstElementChild) observer?.observe(node.firstElementChild);

  const tick = () => {
    rafId = null;
    if (disposed || settled) return;
    const height = node.scrollHeight;
    const viewport = node.clientHeight ?? 0;
    const measured = height > 0 && (typeof node.clientHeight !== "number" || node.clientHeight > 0);
    if (measured && height === lastHeight && viewport === lastViewport) {
      stableFrames += 1;
    } else {
      lastHeight = height;
      lastViewport = viewport;
      stableFrames = 0;
    }
    node.scroll({ top: height, behavior: "instant" });
    if (stableFrames >= frames) {
      finish();
      return;
    }
    rafId = raf(tick);
  };

  timer = setTimeout(finish, maxWaitMs);
  rafId = raf(tick);

  return () => {
    disposed = true;
    cleanup();
  };
}

interface SidebarNode extends SurfaceElement {
  scrollTop: number;
  scrollHeight: number;
  firstElementChild: unknown;
  getBoundingClientRect(): { top: number; bottom: number };
  querySelectorAll(selector: string): ArrayLike<SidebarNode>;
  querySelector(selector: string): unknown;
  scroll(options: { top: number; behavior: "instant" }): void;
  addEventListener(type: string, callback: () => void): void;
  removeEventListener(type: string, callback: () => void): void;
}
type SidebarAnchor = { y: number; row: string | null; inset: number };
// Per plugin client/window, never shared across hosts, teams or list contexts.
const sidebarPositions = new Map<string, SidebarAnchor>();

let sidebarPositionsLoaded = false;
declare const sessionStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void } | undefined;
const SIDEBAR_POSITION_STORAGE = "paseo-bots:sidebar-positions:v1";
function loadSidebarPositions() {
  if (sidebarPositionsLoaded) return;
  sidebarPositionsLoaded = true;
  try {
    const entries: unknown = JSON.parse(typeof sessionStorage === "undefined" ? "[]" : sessionStorage.getItem(SIDEBAR_POSITION_STORAGE) ?? "[]");
    if (!Array.isArray(entries)) return;
    for (const entry of entries.slice(-80)) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const [scope, anchor] = entry;
      if (typeof scope === "string" && anchor && Number.isFinite(anchor.y) && anchor.y >= 0 &&
          (anchor.row === null || typeof anchor.row === "string") && Number.isFinite(anchor.inset)) sidebarPositions.set(scope, anchor);
    }
  } catch { /* Restricted storage still permits in-memory route restoration. */ }
}
function saveSidebarPositions() {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(SIDEBAR_POSITION_STORAGE, JSON.stringify([...sidebarPositions]));
  } catch { /* Private/restricted windows can keep using in-memory anchors. */ }
}

/** Preserve a measured row through host-owned route mounts and cached-screen Back/Forward.
 * Native has no DOM; its existing ScrollView/navigation behavior is left intact.
 */
export function trackSidebarPosition(list: WebList, scope: string): { capture(): void; dispose(): void } {
  const noop = { capture() {}, dispose() {} };
  if (!web || !list) return noop;
  const node = list.getScrollableNode() as SidebarNode | null;
  if (!node) return noop;
  loadSidebarPositions();
  let pending = sidebarPositions.get(scope);
  let visible = false;
  let disposed = false;
  const rows = () => Array.from(node.querySelectorAll('[data-testid^="bot-group-"], [data-testid^="bot-chat-"]'));
  const capture = () => {
    if (disposed || pending || !surfaceIsVisible(node)) return;
    const top = node.getBoundingClientRect().top;
    // The latest row start above the viewport is the innermost visible anchor.
    const candidates = rows().filter(row => row.getBoundingClientRect().bottom > top);
    const row = candidates.filter(row => row.getBoundingClientRect().top <= top + 1).at(-1) ?? candidates[0];
    sidebarPositions.delete(scope);
    sidebarPositions.set(scope, { y: node.scrollTop, row: row?.getAttribute?.("data-testid") ?? null,
      inset: row ? row.getBoundingClientRect().top - top : 0 });
    if (sidebarPositions.size > 80) sidebarPositions.delete(sidebarPositions.keys().next().value!);
    saveSidebarPositions();
  };
  const sync = () => {
    if (disposed) return;
    if (!surfaceIsVisible(node)) { visible = false; return; }
    if (!visible) { pending = sidebarPositions.get(scope); visible = true; }
    if (pending) {
      // Other Bot groups can still change the anchor's absolute position while
      // their initial queries replace skeletons. Never record those clamped offsets.
      if (node.querySelector('[aria-label="Loading chats"]')) return;
      const row = rows().find(row => row.getAttribute?.("data-testid") === pending!.row);
      const y = row ? node.scrollTop + row.getBoundingClientRect().top - node.getBoundingClientRect().top - pending.inset : pending.y;
      const target = Math.max(0, Math.min(y, node.scrollHeight - node.clientHeight));
      if (Math.abs(node.scrollTop - target) > 0.5) node.scroll({ top: target, behavior: "instant" });
      pending = undefined;
    }
    capture();
  };
  const changed = () => {
    // Background title/message updates may reorder rows or alter their measured height.
    if (visible && !pending) pending = sidebarPositions.get(scope);
    sync();
  };
  const stopVisibility = observeSurfaceVisibility(node, () => {
    if (surfaceIsVisible(node) !== visible) sync();
  });
  const resize = ResizeObserverCtor ? new ResizeObserverCtor(changed) : null;
  if (node.firstElementChild) resize?.observe(node.firstElementChild);
  const Mutation = (globalThis as { MutationObserver?: new (callback: () => void) => {
    observe(target: unknown, options: { childList: boolean; subtree: boolean }): void; disconnect(): void;
  } }).MutationObserver;
  const mutation = Mutation ? new Mutation(changed) : null;
  mutation?.observe(node, { childList: true, subtree: true });
  node.addEventListener("scroll", capture);
  const userInput = () => { pending = undefined; capture(); };
  node.addEventListener("wheel", userInput);
  node.addEventListener("pointerdown", userInput);
  node.addEventListener("keydown", userInput);
  sync();
  return { capture, dispose() { capture(); disposed = true; node.removeEventListener("scroll", capture);
    node.removeEventListener("wheel", userInput); node.removeEventListener("pointerdown", userInput); node.removeEventListener("keydown", userInput);
    stopVisibility(); resize?.disconnect(); mutation?.disconnect(); } };
}

// Per JS runtime, keyed by positionKey.
const nativeSidebarPositions = new Map<string, number>();

export function trackNativeSidebarPosition(list: () => { scrollTo(options: { y: number; animated: boolean }): void } | null) {
  let scope = "";
  let pending: number | undefined;
  let y = 0;
  let content = 0;
  let viewport = 0;
  let settled = false;
  const capture = () => {
    if (!scope || pending !== undefined) return;
    nativeSidebarPositions.delete(scope);
    if (y > 0) nativeSidebarPositions.set(scope, y);
    if (nativeSidebarPositions.size > 80) nativeSidebarPositions.delete(nativeSidebarPositions.keys().next().value!);
  };
  const restore = () => {
    if (pending === undefined || !viewport || !content) return;
    const maxOffset = Math.max(0, content - viewport);
    // 1px slack for sub-pixel offsets; a list that really got shorter is clamped once chats finished loading.
    if (maxOffset + 1 < pending && !settled) return;
    const target = list();
    if (!target) return;
    y = Math.min(pending, maxOffset);
    target.scrollTo({ y, animated: false });
    pending = undefined;
  };
  const scrollProps = {
    scrollEventThrottle: 16,
    onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) { y = e.nativeEvent.contentOffset.y; capture(); },
    onLayout(e: LayoutChangeEvent) { viewport = e.nativeEvent.layout.height; restore(); },
    onContentSizeChange(_w: number, h: number) { content = h; restore(); },
    onScrollBeginDrag() { pending = undefined; },
  };
  return {
    setLoading(next: boolean) { settled = !next; },
    track(next: string) {
      // Drop stale content height from the previous scope; keep y because the same ScrollView retains its real offset.
      if (next !== scope) content = 0;
      scope = next;
      pending = nativeSidebarPositions.get(next);
      restore();
      return { capture, dispose: capture };
    },
    scrollProps,
  };
}

export interface PickedFile {
  name: string;
  mimeType: string;
  size: number;
  /** File contents, base64 without the data: prefix. */
  base64: string;
}

/** A picked, pasted or dropped file whose size is known before its bytes are read. */
export interface FileHandle {
  name: string;
  mimeType: string;
  size: number;
  readBase64(): Promise<string>;
}

/** Native has no file picker available to plugins; web uses a hidden file input like Paseo's own composer. */
export const canPickFiles = web;

function readBase64(file: DomFile): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? "").replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(new Error(`Couldn't read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function toHandle(file: DomFile): FileHandle {
  return { name: file.name || "file", mimeType: file.type || "application/octet-stream", size: file.size, readBase64: () => readBase64(file) };
}

/** Opens the browser's file picker. Resolves with lazy handles so sizes can be checked before reading. */
export function pickFileHandles(options: { accept?: string; multiple?: boolean } = {}): Promise<FileHandle[]> {
  if (!web) return Promise.resolve([]);
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = options.multiple ?? true;
    if (options.accept) input.accept = options.accept;
    input.style.display = "none";
    let done = false;
    const finish = (files: FileHandle[]) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(files);
    };
    input.onchange = () => finish(Array.from(input.files ?? []).map(toHandle));
    input.addEventListener("cancel", () => finish([]));
    document.body.appendChild(input);
    input.click();
  });
}

/** A picture as a small square WebP data URL: its centre, scaled down to `size` pixels (avatars). */
export async function squareImage(source: string, size: number): Promise<string> {
  const image = document.createElement("img");
  image.src = source;
  await image.decode();
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!side || !context) throw new Error("That picture couldn't be read.");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
  return canvas.toDataURL("image/webp", 0.85);
}

export function decodeUtf8(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** The DOM node behind a React Native ref on web (react-native-web refs are the host elements). */
export function domNode(ref: unknown): DomElement | null {
  if (!web || !ref || typeof ref !== "object") return null;
  const candidate = ref as Partial<DomElement> & { getNativeRef?: () => unknown };
  if (typeof candidate.addEventListener === "function") return candidate as DomElement;
  const inner = candidate.getNativeRef?.();
  return inner && typeof (inner as DomElement).addEventListener === "function" ? (inner as DomElement) : null;
}

/** Scrolls a React Native view's element to the middle of its scroller (web; list estimates can be off for tall rows). */
export function scrollIntoView(ref: unknown): void {
  const node = domNode(ref) as (DomElement & { scrollIntoView?(options: { block: string; behavior: string }): void }) | null;
  node?.scrollIntoView?.({ block: "center", behavior: "smooth" });
}

/** Calls `onFind` for ⌘F / Ctrl+F instead of the browser's own find. */
export function listenForFind(onFind: () => void): () => void {
  const target = globalThis as { addEventListener?(type: "keydown", listener: (event: KeyEventLike) => void, capture: boolean): void; removeEventListener?(type: "keydown", listener: (event: KeyEventLike) => void, capture: boolean): void };
  if (!web || !target.addEventListener) return () => {};
  const handler = (event: KeyEventLike) => {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "f" || event.shiftKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    onFind();
  };
  target.addEventListener("keydown", handler, true);
  return () => target.removeEventListener?.("keydown", handler, true);
}
interface KeyEventLike {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

// ---------------------------------------------------------------- clipboard images

function clipboardFiles(data: DataTransferLike | null | undefined): DomFile[] {
  if (!data) return [];
  const files: DomFile[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  if (files.length === 0) files.push(...Array.from(data.files ?? []));
  return files;
}

/**
 * Paseo's usePasteImagesEffect: pasting images into the textarea attaches them instead of
 * inserting anything. Text pastes are left alone.
 */
export function listenForImagePaste(element: DomElement | null, onImages: (files: FileHandle[]) => void): () => void {
  if (!web || !element) return () => {};
  const handler = (event: DomEvent) => {
    const images = clipboardFiles(event.clipboardData).filter((file) => file.type.toLowerCase().startsWith("image/"));
    if (images.length === 0) return;
    event.preventDefault();
    onImages(
      images.map((file, index) => {
        // Screenshots arrive as a generic "image.png"; name them like pasted files.
        const generic = !file.name || /^image\.\w+$/i.test(file.name);
        const extension = (file.type.split("/")[1] ?? "png").replace("jpeg", "jpg");
        return { ...toHandle(file), name: generic ? `Pasted image ${index + 1}.${extension}` : file.name };
      }),
    );
  };
  element.addEventListener("paste", handler);
  return () => element.removeEventListener("paste", handler);
}

// ---------------------------------------------------------------- drag and drop

// Lucide "upload" (Paseo's drop backdrop icon), inlined because this overlay is plain DOM.
const UPLOAD_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m17 8-5-5-5 5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/></svg>';

function hasFiles(data: DataTransferLike | null | undefined): boolean {
  return Array.from(data?.types ?? []).includes("Files");
}

/**
 * Paseo's FileDropZone for the chat pane: dragging files over `zone` dims it with the
 * "Drop files here" backdrop, and dropping hands the files over.
 */
export function listenForFileDrop(
  zone: DomElement | null,
  options: { label: string; background: string; foreground: string; isEnabled(): boolean; onFiles(files: FileHandle[]): void },
): () => void {
  if (!web || !zone || typeof zone.appendChild !== "function") return () => {};
  let depth = 0;
  let overlay: DomDiv | null = null;
  const show = () => {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.setAttribute("aria-hidden", "true");
    Object.assign(overlay.style, {
      position: "absolute",
      top: "0",
      left: "0",
      right: "0",
      bottom: "0",
      zIndex: "1000",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: "8px",
      pointerEvents: "none",
      color: options.foreground,
    });
    overlay.innerHTML = `<div style="position:absolute;inset:0;background:${options.background};opacity:0.7"></div><div style="position:relative;display:flex;flex-direction:column;align-items:center;gap:8px">${UPLOAD_SVG}<div style="font-size:14px;font-weight:500">${options.label}</div></div>`;
    zone.appendChild!(overlay);
  };
  const hide = () => {
    depth = 0;
    overlay?.remove();
    overlay = null;
  };
  const onEnter = (event: DomEvent) => {
    if (!hasFiles(event.dataTransfer) || !options.isEnabled()) return;
    event.preventDefault();
    depth += 1;
    show();
  };
  const onOver = (event: DomEvent) => {
    if (!hasFiles(event.dataTransfer) || !options.isEnabled()) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    show();
  };
  const onLeave = (event: DomEvent) => {
    if (!hasFiles(event.dataTransfer)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) hide();
  };
  const onDrop = (event: DomEvent) => {
    if (!hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    hide();
    if (!options.isEnabled()) return;
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) options.onFiles(files.map(toHandle));
  };
  zone.addEventListener("dragenter", onEnter);
  zone.addEventListener("dragover", onOver);
  zone.addEventListener("dragleave", onLeave);
  zone.addEventListener("drop", onDrop);
  return () => {
    zone.removeEventListener("dragenter", onEnter);
    zone.removeEventListener("dragover", onOver);
    zone.removeEventListener("dragleave", onLeave);
    zone.removeEventListener("drop", onDrop);
    hide();
  };
}

// ---------------------------------------------------------------- textarea height

const COPIED_STYLES = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "fontVariant",
  "lineHeight",
  "letterSpacing",
  "wordSpacing",
  "textTransform",
  "textIndent",
  "whiteSpace",
  "wordWrap",
  "overflowWrap",
  "wordBreak",
  "tabSize",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
] as const;

export interface TextMeasurer {
  /** Content height of `text` laid out like `source`, or null when it can't be measured yet. */
  measure(source: DomElement | null, text: string): number | null;
  dispose(): void;
}

/** Paseo's composer/input/height.web.ts: a hidden mirror textarea measures the draft's scrollHeight. */
export function createTextMeasurer(): TextMeasurer | null {
  if (!web || typeof document === "undefined") return null;
  const mirror = document.createElement("textarea");
  mirror.setAttribute("aria-hidden", "true");
  mirror.setAttribute("tabindex", "-1");
  mirror.readOnly = true;
  mirror.rows = 1;
  Object.assign(mirror.style, {
    position: "absolute",
    top: "0",
    left: "0",
    visibility: "hidden",
    pointerEvents: "none",
    overflow: "hidden",
    border: "0",
    margin: "0",
    resize: "none",
    zIndex: "-1",
    boxSizing: "border-box",
    height: "0",
  });
  document.body.appendChild(mirror);
  return {
    measure(source, text) {
      if (!source || source.clientWidth <= 0) return null;
      const computed = window.getComputedStyle(source);
      for (const property of COPIED_STYLES) mirror.style[property] = computed[property];
      mirror.style.width = `${source.clientWidth}px`;
      mirror.value = text.endsWith("\n") ? `${text} ` : text;
      return mirror.scrollHeight;
    },
    dispose: () => mirror.remove(),
  };
}

type ResizeObserverLike = { observe(target: unknown): void; disconnect(): void };
const ResizeObserverCtor = (globalThis as { ResizeObserver?: new (callback: () => void) => ResizeObserverLike }).ResizeObserver;

interface SurfaceElement {
  clientWidth: number;
  clientHeight: number;
  isConnected?: boolean;
  parentElement?: SurfaceElement | null;
  getAttribute?(name: string): string | null;
}
type MutationObserverLike = { observe(target: unknown, options: { attributes: boolean; attributeFilter: string[] }): void; disconnect(): void };

/** Layout presence, not viewport intersection: scrolling must not disconnect a surface. */
export function surfaceIsVisible(node: unknown): boolean {
  if (!node) return false;
  if (!web) return true;
  const element = node as SurfaceElement;
  if (element.isConnected === false || !(element.clientWidth > 0) || !(element.clientHeight > 0)) return false;
  for (let current: SurfaceElement | null | undefined = element; current; current = current.parentElement) {
    if (current.getAttribute?.("aria-hidden") === "true" || current.getAttribute?.("hidden") != null) return false;
    const style = window.getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
  }
  return true;
}

/** True when a connected web node or one of its ancestors is explicitly hidden. */
export function surfaceIsExplicitlyHidden(node: unknown): boolean {
  if (!web || !node) return false;
  const element = node as SurfaceElement;
  if (element.isConnected === false) return false;
  const getStyle =
    typeof window !== "undefined" && typeof window.getComputedStyle === "function"
      ? (target: SurfaceElement) => window.getComputedStyle(target)
      : null;
  for (let current: SurfaceElement | null | undefined = element; current; current = current.parentElement) {
    if (current.getAttribute?.("aria-hidden") === "true" || current.getAttribute?.("hidden") != null) return true;
    const style = getStyle?.(current);
    if (style && (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse")) return true;
  }
  return false;
}

export function observeWindowFocus(onFocus: () => void): () => void {
  if (!web || typeof window === "undefined" || typeof document === "undefined") return () => {};
  const report = () => {
    if (document.visibilityState === "visible") onFocus();
  };
  window.addEventListener("focus", report);
  document.addEventListener("visibilitychange", report, false);
  return () => {
    window.removeEventListener("focus", report);
    document.removeEventListener("visibilitychange", report, false);
  };
}

/** Expo may retain a mounted screen under a hidden ancestor after navigation. */
export function observeSurfaceVisibility(node: unknown, onChange: () => void): () => void {
  if (!web || !node) return () => {};
  const element = node as SurfaceElement;
  const resize = ResizeObserverCtor ? new ResizeObserverCtor(onChange) : null;
  resize?.observe(element);
  const MutationObserverCtor = (globalThis as { MutationObserver?: new (callback: () => void) => MutationObserverLike }).MutationObserver;
  const mutation = MutationObserverCtor ? new MutationObserverCtor(onChange) : null;
  for (let current: SurfaceElement | null | undefined = element; current; current = current.parentElement) {
    mutation?.observe(current, { attributes: true, attributeFilter: ["style", "class", "hidden", "aria-hidden"] });
  }
  return () => { resize?.disconnect(); mutation?.disconnect(); };
}

/** Calls back when the element's width changes (the draft re-wraps). */
export function observeWidth(element: DomElement | null, onChange: () => void): () => void {
  if (!web || !element || !ResizeObserverCtor) return () => {};
  let width = element.clientWidth;
  const observer = new ResizeObserverCtor(() => {
    if (Math.abs(element.clientWidth - width) < 1) return;
    width = element.clientWidth;
    onChange();
  });
  observer.observe(element);
  return () => observer.disconnect();
}

/** A touch screen is present (an iPad, a touch laptop), even next to a mouse or trackpad. */
export function hasTouchScreen(): boolean {
  if (!web || typeof window === "undefined") return false;
  const query = (window as { matchMedia?: (query: string) => { matches: boolean } }).matchMedia?.("(any-pointer: coarse)");
  const points = (window as { navigator?: { maxTouchPoints?: number } }).navigator?.maxTouchPoints ?? 0;
  return Boolean(query?.matches) || points > 0;
}

// ---------------------------------------------------------------- focus

/** utils/web-focus.ts focusWithRetries: keeps trying for a moment while the surface mounts. */
export function focusWithRetries(element: () => DomElement | null, timeoutMs = 1500): () => void {
  if (!web) return () => {};
  let cancelled = false;
  const deadline = Date.now() + timeoutMs;
  const tick = () => {
    if (cancelled) return;
    const node = element();
    try {
      node?.focus?.();
    } catch {
      // ignore
    }
    if ((node && document.activeElement === node) || Date.now() >= deadline) return;
    requestAnimationFrame(() => requestAnimationFrame(tick));
  };
  requestAnimationFrame(tick);
  return () => {
    cancelled = true;
  };
}

// ---------------------------------------------------------------- app state and dialogs

/** A value from the browser's localStorage; null off the web or when storage can't be read. */
export function readWebStorage(key: string): string | null {
  if (!web) return null;
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Writes to the browser's localStorage; a no-op off the web or when storage refuses (quota, disabled). */
export function writeWebStorage(key: string, value: string): void {
  if (!web) return;
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  } catch {
    // Quota exceeded or storage disabled.
  }
}

/** Adds a stylesheet to the page once, updating it when the CSS changes; a no-op off the web. */
export function ensureStyle(id: string, css: string): void {
  if (!web || typeof document === "undefined" || !document.head) return;
  const existing = document.getElementById(id);
  if (existing) {
    if (existing.textContent !== css) existing.textContent = css;
    return;
  }
  const node = document.createElement("style");
  node.id = id;
  node.textContent = css;
  document.head.appendChild(node);
}

/** Whether the pointer can hover, as on desktop web; false on phones, true when the browser can't say. */
export function hoverCapable(): boolean {
  if (!web) return false;
  try {
    return typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(hover: hover)").matches : true;
  } catch {
    return true;
  }
}

/** Paseo's desktop dialog bridge and the browser's confirm(). */
const webHost = globalThis as unknown as {
  paseoDesktop?: { dialog?: { ask?: (message: string, options: { title: string; okLabel: string; cancelLabel: string; kind: "warning" | "info" }) => Promise<boolean> } };
  confirm?: (message?: string) => boolean;
};

export interface WebConfirmInput {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive: boolean;
}

/** Paseo's confirmDialog on the web: the Electron dialog on desktop, confirm() in a browser. False off the web. */
export async function confirmOnWeb(input: WebConfirmInput): Promise<boolean> {
  if (!web) return false;
  (document.activeElement as { blur?: () => void } | null)?.blur?.();
  const ask = webHost.paseoDesktop?.dialog?.ask;
  if (typeof ask === "function") {
    return ask(input.message, { title: input.title, okLabel: input.confirmLabel, cancelLabel: input.cancelLabel, kind: input.destructive ? "warning" : "info" });
  }
  return webHost.confirm ? webHost.confirm(`${input.title}\n\n${input.message}`) : false;
}


// Shared DOM tooltips. The caller supplies appearance so this module never imports
// native.ts or typography.ts, which already use web helpers.
type TooltipSide = "top" | "bottom";
interface TooltipElement {
  closest(selector: string): TooltipElement | null;
  contains(node: unknown): boolean;
  getAttribute(name: string): string | null;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
}
interface TooltipEvent { target: unknown; relatedTarget: unknown; pointerType?: string; key?: string }
export interface WebTooltipAppearance {
  borderColor: string; backgroundColor: string; color: string; mutedColor: string;
  boxShadow: string; fontSize: number; detailFontSize: number;
}
const SELECTOR = "[data-pb-tip]";
const DELAY_MS = 300;
const OFFSET = 8;
const EDGE = 8;
/** Paseo's compact breakpoint (styles/unistyles.ts: md starts at 720). */
const COMPACT_WIDTH = 720;
const UI_FONT = "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";


/** Current browser viewport width, or null off the web. */
export function webViewportWidth(): number | null {
  return web && typeof window !== "undefined" && typeof window.innerWidth === "number" && window.innerWidth > 0
    ? window.innerWidth
    : null;
}

export function webTooltipsShown(): boolean {
  return web && typeof window !== "undefined" && window.innerWidth >= COMPACT_WIDTH;
}

/** Starts the shared tooltip on web; returns its cleanup. */
export function installWebTooltips(appearance: () => WebTooltipAppearance): () => void {
  if (!web || typeof document === "undefined") return () => {};
  let anchor: TooltipElement | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let bubble: DomDiv | null = null;

  const hide = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    anchor = null;
    if (bubble) bubble.style.opacity = "0";
  };

  const show = (target: TooltipElement) => {
    const label = target.getAttribute("data-pb-tip");
    if (!label || !webTooltipsShown()) return;
    const look = appearance();
    bubble ??= document.createElement("div");
    Object.assign(bubble.style, {
      position: "fixed",
      zIndex: "2147483000",
      pointerEvents: "none",
      maxWidth: "280px",
      padding: "4px 8px",
      borderRadius: "12px",
      borderWidth: "1px",
      borderStyle: "solid",
      borderColor: look.borderColor,
      backgroundColor: look.backgroundColor,
      color: look.color,
      boxShadow: look.boxShadow,
      fontFamily: window.getComputedStyle(target).fontFamily || UI_FONT,
      fontSize: `${look.fontSize}px`,
      lineHeight: "1.4",
      whiteSpace: "normal",
      transition: "opacity 80ms ease-out",
      opacity: "0",
      left: "-9999px",
      top: "-9999px",
    });
    const lines = target.getAttribute("data-pb-tip-lines")?.split("\n") ?? [];
    const details = target.getAttribute("data-pb-tip-details")?.split("\n") ?? [];
    bubble.style.minWidth = details.length ? "200px" : "0";
    bubble.textContent = "";
    // Paseo's context meter tooltip: foreground 14pt lines, then muted 12pt details, 6 apart.
    [label, ...lines, ...details].forEach((text, index) => {
      const line = document.createElement("div");
      line.textContent = text;
      const detail = index > lines.length;
      Object.assign(line.style, {
        marginTop: index === 0 ? "0" : "6px",
        color: detail ? look.mutedColor : "inherit",
        fontSize: detail ? `${look.detailFontSize}px` : "inherit",
      });
      bubble?.appendChild(line);
    });
    bubble.setAttribute("role", "tooltip");
    document.body.appendChild(bubble);
    const rect = target.getBoundingClientRect();
    const width = bubble.offsetWidth;
    const height = bubble.offsetHeight;
    const wanted = (target.getAttribute("data-pb-tip-side") as TooltipSide | null) ?? "top";
    const above = rect.top - height - OFFSET;
    const below = rect.top + rect.height + OFFSET;
    // Paseo flips to the other side when the preferred one hasn't the room.
    const side: TooltipSide = wanted === "top" ? (above < EDGE && below + height <= window.innerHeight - EDGE ? "bottom" : "top") : below + height > window.innerHeight - EDGE && above >= EDGE ? "top" : "bottom";
    const left = Math.max(EDGE, Math.min(window.innerWidth - width - EDGE, rect.left + (rect.width - width) / 2));
    bubble.style.left = `${left}px`;
    bubble.style.top = `${Math.max(EDGE, Math.min(window.innerHeight - height - EDGE, side === "top" ? above : below))}px`;
    bubble.style.opacity = "1";
  };

  const over = (event: TooltipEvent) => {
    if (event.pointerType === "touch") return;
    const target = (event.target as TooltipElement | null)?.closest?.(SELECTOR) ?? null;
    if (target === anchor) return;
    hide();
    if (!target) return;
    anchor = target;
    timer = setTimeout(
      () => {
        timer = null;
        if (anchor === target) show(target);
      },
      Number(target.getAttribute("data-pb-tip-delay") ?? DELAY_MS),
    );
  };
  const out = (event: TooltipEvent) => {
    if (anchor && !anchor.contains(event.relatedTarget)) hide();
  };
  const key = (event: { key?: string }) => {
    if (event.key === "Escape") hide();
  };

  document.addEventListener("pointerover", over, true);
  document.addEventListener("pointerout", out, true);
  document.addEventListener("pointerdown", hide, true);
  document.addEventListener("keydown", key, true);
  document.addEventListener("scroll", hide, true);
  document.addEventListener("wheel", hide, true);
  return () => {
    hide();
    bubble?.remove();
    document.removeEventListener("pointerover", over, true);
    document.removeEventListener("pointerout", out, true);
    document.removeEventListener("pointerdown", hide, true);
    document.removeEventListener("keydown", key, true);
    document.removeEventListener("scroll", hide, true);
    document.removeEventListener("wheel", hide, true);
  };
}

// ---------------------------------------------------------------- sidebar drag reorder

export interface SidebarChatDragState {
  draggedChatId: string | null;
}

export interface SidebarBotDragState {
  draggedBotId: string | null;
}

interface DragRowElement {
  style?: DomStyle & { backgroundColor?: string; borderRadius?: string };
  getAttribute?(name: string): string | null;
  getBoundingClientRect(): { top: number; bottom: number };
  closest?(selector: string): DragRowElement | null;
}
interface DragGroupElement extends DomElement {
  querySelectorAll?(selector: string): ArrayLike<DragRowElement>;
  contains?(node: unknown): boolean;
}
interface DragPointerEvent {
  button?: number;
  /** Pressed buttons; 0 means none (undefined when the event doesn't say). */
  buttons?: number;
  pointerId?: number;
  pointerType?: string;
  clientX: number;
  clientY: number;
  target?: unknown;
  preventDefault?(): void;
}
interface DragClickEvent {
  preventDefault?(): void;
  stopPropagation?(): void;
}
interface DragScrollNode {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  getBoundingClientRect(): { top: number; bottom: number };
  scroll(options: { top: number; behavior: "instant" }): void;
}
interface GlobalEventHost {
  addEventListener?(type: string, listener: (event: unknown) => void, capture?: boolean): void;
  removeEventListener?(type: string, listener: (event: unknown) => void, capture?: boolean): void;
}

const DRAG_THRESHOLD_PX = 5;
const AUTOSCROLL_EDGE_PX = 36;
const AUTOSCROLL_MAX_STEP_PX = 10;
const CHAT_ROW_SELECTOR = '[data-testid^="bot-chat-"]';
const CHAT_KEBAB_SELECTOR = '[data-testid="chat-row-kebab"]';
const CHAT_TEST_ID_PREFIX = "bot-chat-";
const BOT_GROUP_SELECTOR = '[data-testid^="bot-group-"]';
const BOT_ROW_SELECTOR = '[data-testid^="bot-row-"]';
const BOT_ACTIONS_SELECTOR = '[data-testid="bot-row-actions"]';
const BOT_GROUP_PREFIX = "bot-group-";
const DRAG_SHADOW = "0 6px 20px rgba(0, 0, 0, 0.22)";
const SIBLING_TRANSITION = "transform 180ms cubic-bezier(0.2, 0, 0, 1)";
const MANAGED_STYLE_KEYS = ["transform", "transition", "opacity", "zIndex", "boxShadow", "pointerEvents", "willChange"] as const;
type ManagedStyleKey = typeof MANAGED_STYLE_KEYS[number];

interface RowSnapshot {
  el: DragRowElement;
  top: number;
  bottom: number;
  mid: number;
  saved: Partial<Record<ManagedStyleKey | "backgroundColor" | "borderRadius", string | undefined>>;
}

interface VerticalDragReorderOptions {
  enabled: boolean;
  rowSelector: string;
  testIdPrefix: string;
  handleSelector?: string;
  ignoreSelector?: string;
  layoutMode?: "center" | "leading-edge";
  dragSurfaceBackground?: string;
  getPartition?: (id: string) => string | null;
  onStateChange(draggedId: string | null): void;
  onDrop(id: string, targetIndex: number): void;
}

function listenForVerticalDragReorder(
  containerRef: unknown,
  scrollList: WebList,
  options: VerticalDragReorderOptions,
): () => void {
  if (!web || !options.enabled) return () => {};
  const containerNode = domNode(containerRef) as DragGroupElement | null;
  if (!containerNode || typeof containerNode.querySelectorAll !== "function") return () => {};

  const winHost = typeof window !== "undefined" ? (window as unknown as GlobalEventHost) : undefined;
  const globalHost = globalThis as unknown as GlobalEventHost;
  const eventHost = typeof winHost?.addEventListener === "function" ? winHost : globalHost;
  if (typeof eventHost.addEventListener !== "function") return () => {};

  const globals = globalThis as {
    requestAnimationFrame?: (callback: () => void) => number;
    cancelAnimationFrame?: (id: number) => void;
  };
  const layoutMode = options.layoutMode ?? "center";

  interface ActiveSession {
    pointerId: number;
    itemId: string;
    startX: number;
    startY: number;
    lastY: number;
    active: boolean;
    fromIndex: number;
    targetIndex: number;
    minSlot: number;
    maxSlot: number;
    startScrollTop: number;
    draggedSpan: number;
    minDy: number;
    maxDy: number;
    baseline: RowSnapshot[];
    savedCursor?: string;
    savedUserSelect?: string;
  }

  let session: ActiveSession | null = null;
  let rafId: number | null = null;
  let clickSuppressor: ((event: unknown) => void) | null = null;
  let clickTimer: ReturnType<typeof setTimeout> | null = null;

  const stopClickSuppressor = () => {
    if (clickTimer !== null) {
      clearTimeout(clickTimer);
      clickTimer = null;
    }
    if (clickSuppressor) {
      eventHost.removeEventListener?.("click", clickSuppressor, true);
      clickSuppressor = null;
    }
  };

  const suppressNextClick = () => {
    stopClickSuppressor();
    const handler = (raw: unknown) => {
      const click = raw as DragClickEvent | undefined;
      click?.preventDefault?.();
      click?.stopPropagation?.();
      stopClickSuppressor();
    };
    clickSuppressor = handler;
    eventHost.addEventListener?.("click", handler, true);
    clickTimer = setTimeout(stopClickSuppressor, 0);
  };

  const stopAutoScroll = () => {
    if (rafId !== null) {
      globals.cancelAnimationFrame?.(rafId);
      rafId = null;
    }
  };

  const readScrollTop = (): number => {
    const node = scrollList?.getScrollableNode() as Partial<DragScrollNode> | null | undefined;
    return typeof node?.scrollTop === "number" ? node.scrollTop : 0;
  };

  const idOf = (row: DragRowElement): string => {
    const testId = row.getAttribute?.("data-testid") ?? "";
    return testId.startsWith(options.testIdPrefix) ? testId.slice(options.testIdPrefix.length) : "";
  };

  const readRows = () =>
    Array.from(containerNode.querySelectorAll?.(options.rowSelector) ?? []).filter((row) =>
      containerNode.contains ? containerNode.contains(row) : true,
    );

  const captureBaseline = (current: ActiveSession): boolean => {
    const rows = readRows();
    const fromIndex = rows.findIndex((row) => idOf(row) === current.itemId);
    if (fromIndex === -1 || rows.length < 2) return false;

    let minSlot = 0;
    let maxSlot = rows.length - 1;
    if (options.getPartition) {
      const partition = options.getPartition(current.itemId);
      if (partition === null) return false;
      minSlot = fromIndex;
      maxSlot = fromIndex;
      while (minSlot > 0 && options.getPartition(idOf(rows[minSlot - 1]!)) === partition) minSlot -= 1;
      while (maxSlot < rows.length - 1 && options.getPartition(idOf(rows[maxSlot + 1]!)) === partition) maxSlot += 1;
      if (maxSlot - minSlot < 1) return false;
    }

    const baseline: RowSnapshot[] = rows.map((el) => {
      const rect = el.getBoundingClientRect();
      const saved: RowSnapshot["saved"] = {};
      if (el.style) {
        for (const key of MANAGED_STYLE_KEYS) saved[key] = el.style[key];
        if (options.dragSurfaceBackground) {
          saved.backgroundColor = el.style.backgroundColor;
          saved.borderRadius = el.style.borderRadius;
        }
      }
      return {
        el,
        top: rect.top,
        bottom: rect.bottom,
        mid: rect.top + (rect.bottom - rect.top) / 2,
        saved,
      };
    });

    const first = baseline[minSlot]!;
    const last = baseline[maxSlot]!;
    const dragged = baseline[fromIndex]!;
    const draggedSpan =
      fromIndex < baseline.length - 1
        ? baseline[fromIndex + 1]!.top - dragged.top
        : dragged.bottom - baseline[fromIndex - 1]!.bottom;

    current.fromIndex = fromIndex;
    current.targetIndex = fromIndex;
    current.minSlot = minSlot;
    current.maxSlot = maxSlot;
    current.startScrollTop = readScrollTop();
    current.draggedSpan = Math.max(0, draggedSpan);
    current.minDy = first.top - dragged.top;
    current.maxDy = last.bottom - dragged.bottom;
    current.baseline = baseline;
    return true;
  };

  const applyLayout = (current: ActiveSession, clientY: number) => {
    const scrollDelta = readScrollTop() - current.startScrollTop;
    const rawDy = clientY - current.startY + scrollDelta;
    const dy = Math.max(current.minDy, Math.min(current.maxDy, rawDy));
    const dragged = current.baseline[current.fromIndex]!;

    let targetIndex = current.fromIndex;
    if (dy > 0) {
      const edge = layoutMode === "leading-edge" ? dragged.bottom + dy : dragged.mid + dy;
      for (let i = current.fromIndex + 1; i <= current.maxSlot; i++) {
        const row = current.baseline[i]!;
        if (edge >= row.mid || (i === current.maxSlot && dy >= current.maxDy - 1 && rawDy > 0)) {
          targetIndex = i;
        }
      }
    } else if (dy < 0) {
      const edge = layoutMode === "leading-edge" ? dragged.top + dy : dragged.mid + dy;
      for (let i = current.fromIndex - 1; i >= current.minSlot; i--) {
        const row = current.baseline[i]!;
        if (edge <= row.mid || (i === current.minSlot && dy <= current.minDy + 1 && rawDy < 0)) {
          targetIndex = i;
        }
      }
    }
    current.targetIndex = targetIndex;

    if (dragged.el.style) {
      const scale = layoutMode === "leading-edge" ? "scale(1.01)" : "scale(1.02)";
      dragged.el.style.transform = `translate3d(0px, ${Math.round(dy)}px, 0px) ${scale}`;
      dragged.el.style.transition = "none";
      dragged.el.style.opacity = options.dragSurfaceBackground ? "1" : "0.92";
      dragged.el.style.zIndex = "1000";
      dragged.el.style.boxShadow = DRAG_SHADOW;
      dragged.el.style.pointerEvents = "none";
      dragged.el.style.willChange = "transform";
      if (options.dragSurfaceBackground) {
        dragged.el.style.backgroundColor = options.dragSurfaceBackground;
        dragged.el.style.borderRadius = "8px";
      }
    }

    for (let i = current.minSlot; i <= current.maxSlot; i++) {
      if (i === current.fromIndex) continue;
      const style = current.baseline[i]!.el.style;
      if (!style) continue;
      let shift = 0;
      if (current.fromIndex < targetIndex && i > current.fromIndex && i <= targetIndex) {
        shift = -current.draggedSpan;
      } else if (current.fromIndex > targetIndex && i >= targetIndex && i < current.fromIndex) {
        shift = current.draggedSpan;
      }
      style.transform = shift === 0 ? "" : `translate3d(0px, ${Math.round(shift)}px, 0px)`;
      style.transition = SIBLING_TRANSITION;
      style.zIndex = "1";
      style.pointerEvents = "none";
      style.willChange = "transform";
    }
  };

  const restoreRows = (current: ActiveSession) => {
    for (const row of current.baseline) {
      const style = row.el.style;
      if (!style) continue;
      for (const key of MANAGED_STYLE_KEYS) {
        style[key] = row.saved[key] ?? "";
      }
      if (options.dragSurfaceBackground) {
        style.backgroundColor = row.saved.backgroundColor ?? "";
        style.borderRadius = row.saved.borderRadius ?? "";
      }
    }
  };

  const restoreBodyStyle = (current: ActiveSession) => {
    if (!current.active || typeof document === "undefined" || !document.body?.style) return;
    document.body.style.cursor = current.savedCursor;
    document.body.style.userSelect = current.savedUserSelect;
  };

  const cleanupSession = (emitReset: boolean) => {
    stopAutoScroll();
    const current = session;
    session = null;
    eventHost.removeEventListener?.("pointermove", onPointerMove, true);
    eventHost.removeEventListener?.("pointerup", onPointerUp, true);
    eventHost.removeEventListener?.("pointercancel", onCancel, true);
    eventHost.removeEventListener?.("keydown", onKeyDown, true);
    eventHost.removeEventListener?.("blur", onBlur, false);
    if (!current) return;
    if (current.active) restoreRows(current);
    restoreBodyStyle(current);
    if (emitReset && current.active) options.onStateChange(null);
  };

  const scrollStep = (current: ActiveSession, clientY: number): number => {
    const node = scrollList?.getScrollableNode() as Partial<DragScrollNode> | null | undefined;
    if (
      !node ||
      typeof node.getBoundingClientRect !== "function" ||
      typeof node.scroll !== "function" ||
      typeof node.scrollTop !== "number" ||
      typeof node.scrollHeight !== "number" ||
      typeof node.clientHeight !== "number"
    ) {
      return 0;
    }
    const rawDy = clientY - current.startY + (node.scrollTop - current.startScrollTop);
    const box = node.getBoundingClientRect();
    let delta = 0;
    if (clientY < box.top + AUTOSCROLL_EDGE_PX && node.scrollTop > 0 && rawDy > current.minDy) {
      delta = -Math.max(1, Math.round(((box.top + AUTOSCROLL_EDGE_PX - clientY) / AUTOSCROLL_EDGE_PX) * AUTOSCROLL_MAX_STEP_PX));
    } else if (clientY > box.bottom - AUTOSCROLL_EDGE_PX && node.scrollTop < node.scrollHeight - node.clientHeight && rawDy < current.maxDy) {
      delta = Math.max(1, Math.round(((clientY - (box.bottom - AUTOSCROLL_EDGE_PX)) / AUTOSCROLL_EDGE_PX) * AUTOSCROLL_MAX_STEP_PX));
    }
    if (delta === 0) return 0;
    const prevTop = node.scrollTop;
    const nextTop = Math.max(0, Math.min(node.scrollHeight - node.clientHeight, prevTop + delta));
    if (nextTop === prevTop) return 0;
    node.scroll({ top: nextTop, behavior: "instant" });
    return nextTop - prevTop;
  };

  const scheduleAutoScroll = () => {
    if (rafId !== null || typeof globals.requestAnimationFrame !== "function") return;
    const tick = () => {
      rafId = null;
      if (!session?.active) return;
      const moved = scrollStep(session, session.lastY);
      if (moved === 0) return;
      applyLayout(session, session.lastY);
      rafId = globals.requestAnimationFrame?.(tick) ?? null;
    };
    rafId = globals.requestAnimationFrame(tick);
  };

  const onPointerMove = (raw: unknown) => {
    const event = raw as DragPointerEvent;
    if (!session || (event.pointerId ?? 0) !== session.pointerId) return;
    // A release outside the window can be missed; never drag with no button held.
    if (event.buttons === 0) {
      cleanupSession(true);
      return;
    }
    session.lastY = event.clientY;
    if (!session.active) {
      if (Math.hypot(event.clientX - session.startX, event.clientY - session.startY) < DRAG_THRESHOLD_PX) return;
      if (!captureBaseline(session)) {
        cleanupSession(false);
        return;
      }
      session.active = true;
      if (typeof document !== "undefined" && document.body?.style) {
        session.savedCursor = document.body.style.cursor;
        session.savedUserSelect = document.body.style.userSelect;
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
      }
      applyLayout(session, event.clientY);
      options.onStateChange(session.itemId);
    } else {
      applyLayout(session, event.clientY);
    }
    event.preventDefault?.();
    if (scrollStep(session, event.clientY) !== 0) {
      applyLayout(session, event.clientY);
      scheduleAutoScroll();
    } else {
      stopAutoScroll();
    }
  };

  const onPointerUp = (raw: unknown) => {
    const event = raw as DragPointerEvent;
    if (!session || (event.pointerId ?? 0) !== session.pointerId) return;
    const current = session;
    const finalY = typeof event.clientY === "number" ? event.clientY : current.lastY;
    if (current.active) {
      applyLayout(current, finalY);
      suppressNextClick();
    }
    const droppedTo = current.active && current.targetIndex !== current.fromIndex ? current.targetIndex : null;
    cleanupSession(true);
    if (droppedTo !== null) {
      options.onDrop(current.itemId, droppedTo);
    }
  };

  const onCancel = (raw: unknown) => {
    const event = raw as DragPointerEvent;
    if (!session || (event.pointerId !== undefined && event.pointerId !== session.pointerId)) return;
    cleanupSession(true);
  };

  const onKeyDown = (raw: unknown) => {
    const event = raw as { key?: string; preventDefault?(): void };
    if (!session || event.key !== "Escape") return;
    if (session.active) event.preventDefault?.();
    cleanupSession(true);
  };

  const onBlur = () => {
    if (session) cleanupSession(true);
  };

  const onPointerDown = (raw: unknown) => {
    const event = raw as DragPointerEvent;
    if (session) return;
    if (event.button !== undefined && event.button !== 0) return;
    if (event.pointerType === "touch") return;
    const target = event.target as DragRowElement | null | undefined;
    if (options.ignoreSelector && target?.closest?.(options.ignoreSelector)) return;
    if (options.handleSelector && !target?.closest?.(options.handleSelector)) return;
    const row = target?.closest?.(options.rowSelector);
    if (!row || (containerNode.contains && !containerNode.contains(row))) return;
    const itemId = idOf(row);
    if (!itemId || (options.getPartition && options.getPartition(itemId) === null) || readRows().length < 2) return;

    session = {
      pointerId: event.pointerId ?? 0,
      itemId,
      startX: event.clientX,
      startY: event.clientY,
      lastY: event.clientY,
      active: false,
      fromIndex: -1,
      targetIndex: -1,
      minSlot: 0,
      maxSlot: 0,
      startScrollTop: 0,
      draggedSpan: 0,
      minDy: 0,
      maxDy: 0,
      baseline: [],
    };
    eventHost.addEventListener?.("pointermove", onPointerMove, true);
    eventHost.addEventListener?.("pointerup", onPointerUp, true);
    eventHost.addEventListener?.("pointercancel", onCancel, true);
    eventHost.addEventListener?.("keydown", onKeyDown, true);
    eventHost.addEventListener?.("blur", onBlur, false);
  };

  containerNode.addEventListener("pointerdown", onPointerDown as unknown as (event: DomEvent) => void);
  return () => {
    containerNode.removeEventListener("pointerdown", onPointerDown as unknown as (event: DomEvent) => void);
    cleanupSession(true);
    stopClickSuppressor();
  };
}

/**
 * Web-only pointer drag reordering for unpinned chat rows inside one BotGroup.
 * Lifts the dragged row along the vertical axis inside the group bounds and smoothly
 * reflows sibling rows like Paseo's native sidebar. Ignores touch, right-click, kebab, and < 5px clicks.
 */
export function listenForSidebarChatReorder(
  groupRef: unknown,
  scrollList: WebList,
  options: {
    enabled: boolean;
    onStateChange(state: SidebarChatDragState): void;
    onDrop(chatId: string, targetIndex: number): void;
  },
): () => void {
  return listenForVerticalDragReorder(groupRef, scrollList, {
    enabled: options.enabled,
    rowSelector: CHAT_ROW_SELECTOR,
    testIdPrefix: CHAT_TEST_ID_PREFIX,
    ignoreSelector: CHAT_KEBAB_SELECTOR,
    layoutMode: "center",
    onStateChange: (draggedChatId) => options.onStateChange({ draggedChatId }),
    onDrop: options.onDrop,
  });
}

/**
 * Web-only pointer drag reordering for variable-height BotGroups inside the sidebar,
 * grabbed by their BotRow header.
 */
export function listenForSidebarBotReorder(
  scrollList: WebList,
  options: {
    enabled: boolean;
    dragSurfaceBackground?: string;
    getPartition(botId: string): string | null;
    onStateChange(state: SidebarBotDragState): void;
    onDrop(botId: string, targetIndex: number): void;
  },
): () => void {
  const container = scrollList?.getScrollableNode?.() ?? scrollList;
  return listenForVerticalDragReorder(container, scrollList, {
    enabled: options.enabled,
    rowSelector: BOT_GROUP_SELECTOR,
    testIdPrefix: BOT_GROUP_PREFIX,
    handleSelector: BOT_ROW_SELECTOR,
    ignoreSelector: BOT_ACTIONS_SELECTOR,
    layoutMode: "leading-edge",
    dragSurfaceBackground: options.dragSurfaceBackground,
    getPartition: options.getPartition,
    onStateChange: (draggedBotId) => options.onStateChange({ draggedBotId }),
    onDrop: options.onDrop,
  });
}
