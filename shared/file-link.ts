export type ParsedFileLink = {
  path: string;
  lineStart?: number;
  lineEnd?: number;
};

export type ParsedWorkspaceLink =
  | ({ kind: "file" } & ParsedFileLink)
  | { kind: "directory"; reveal?: string };

/**
 * A link in the custom chat view: inside the workspace, a file elsewhere on the host
 * (an absolute `path`, which Paseo's file pane reads like its own chat does), or a
 * local path that can't be shown here (a folder outside the workspace).
 */
export type ParsedChatFileLink =
  | ParsedWorkspaceLink
  | ({ kind: "outside-file" } & ParsedFileLink)
  | { kind: "unavailable" };

/**
 * How a path outside the workspace is treated. `named` is for bare POSIX paths, which
 * could also be Paseo web routes (`/settings`): only a file name with an extension or a
 * line range counts as a file.
 */
type OutsideMode = "reject" | "any" | "named";

const LINE_FRAGMENT = /#L(\d{1,9})(?:C\d{1,9})?(?:-L?(\d{1,9})(?:C\d{1,9})?)?$/i;
const COLON_LINES = /^(.+?):([1-9]\d{0,8})(?::\d{1,9})?(?:-([1-9]\d{0,8})(?::\d{1,9})?)?$/;
const PAREN_LINES = /^(.+?)\(([1-9]\d{0,8})(?:,\d{1,9})?(?:-([1-9]\d{0,8})(?:,\d{1,9})?)?\)$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const NON_FILE_SCHEME = /^(?:tel|sms|mailto|callto|facetime|facetime-audio|geo|urn|javascript|vbscript|data|blob|about|smb|afp|nfs|ms-msdt|search-ms|ms-appinstaller|mhtml|intent|content|android-app):/i;
const URI_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const WINDOWS_DRIVE = /^[A-Za-z]:[\\/]/;

const decodeOnce = (value: string) =>
  value.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try { return decodeURIComponent(run); } catch { return run; }
  });

/** Returns true when `href` starts with a `file:` scheme (ignoring leading whitespace/control chars). */
export function isFileProtocolHref(href: string): boolean {
  return /^[\s\u0000-\u001f]*file:/i.test(href);
}

function toLineRange(startRaw: string, endRaw?: string): Pick<ParsedFileLink, "lineStart" | "lineEnd"> {
  const start = Number(startRaw);
  const end = endRaw !== undefined ? Number(endRaw) : 0;
  const lineStart = start >= 1 ? start : undefined;
  const lineEnd = lineStart !== undefined && end >= lineStart ? end : undefined;
  return { ...(lineStart ? { lineStart } : {}), ...(lineEnd ? { lineEnd } : {}) };
}

function localUriPath(uri: string): { path: string; trailingSlash: boolean } | null {
  if (!/^file:[/\\]/i.test(uri) || /^file:[/\\]{2}(?![/\\]|localhost(?:[/\\]|$))/i.test(uri)) return null;
  try {
    const url = new URL(uri.replace(/#/g, "%23").replace(/\?/g, "%3F"));
    if (url.protocol !== "file:" || url.username || url.password || url.port) return null;
    if (url.hostname && url.hostname.toLowerCase() !== "localhost") return null;
    const path = decodeOnce(url.pathname).normalize("NFC");
    if (!path || CONTROL_CHARS.test(path) || /^[/\\]{2}/.test(path)) return null;
    return { path, trailingSlash: /[/\\]$/.test(path) };
  } catch {
    return null;
  }
}

function canonicalAbsolute(raw: string, windows: boolean): string | null {
  if (!raw || CONTROL_CHARS.test(raw) || /^[/\\]{2}/.test(raw)) return null;
  let rest = raw.normalize("NFC").replace(/\\/g, "/");
  let prefix = "/";
  if (windows) {
    if (/^\/[A-Za-z]:(?:\/|$)/.test(rest)) rest = rest.slice(1);
    const drive = /^([A-Za-z]):(?:\/(.*))?$/.exec(rest);
    if (!drive?.[1]) return null;
    prefix = `${drive[1].toUpperCase()}:/`;
    rest = drive[2] ?? "";
  } else {
    if (!rest.startsWith("/") || rest.startsWith("//")) return null;
    rest = rest.slice(1);
  }
  const stack: string[] = [];
  for (const part of rest.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (stack.length === 0) return null;
      stack.pop();
    } else stack.push(part);
  }
  return stack.length === 0 ? null : `${prefix}${stack.join("/")}`;
}

function resolveOutside(target: string, trailingSlash: boolean, hasLine: boolean, lines: Pick<ParsedFileLink, "lineStart" | "lineEnd">, outside: OutsideMode): ParsedChatFileLink | null {
  if (outside === "reject") return null;
  const name = target.slice(target.lastIndexOf("/") + 1);
  if (outside === "named" && (trailingSlash || (!hasLine && !/[^.]\.[A-Za-z0-9]{1,12}$/.test(name)))) return null;
  if (trailingSlash) return { kind: "unavailable" };
  return { kind: "outside-file", path: target, ...lines };
}

function resolveContained(
  target: string,
  root: string,
  windows: boolean,
  trailingSlash: boolean,
  hasLine: boolean,
  lines: Pick<ParsedFileLink, "lineStart" | "lineEnd">,
  outside: OutsideMode = "reject",
): ParsedChatFileLink | null {
  const same = windows ? target.toLowerCase() === root.toLowerCase() : target === root;
  if (same) return hasLine ? null : { kind: "directory" };
  const rootPrefix = `${root}/`;
  const inside = windows ? target.toLowerCase().startsWith(rootPrefix.toLowerCase()) : target.startsWith(rootPrefix);
  if (!inside) return resolveOutside(target, trailingSlash, hasLine, lines, outside);
  const path = target.slice(rootPrefix.length);
  if (!path || path === "~" || path.startsWith("~/")) return null;
  if (trailingSlash) return hasLine ? null : { kind: "directory", reveal: path };
  return { kind: "file", path, ...lines };
}

/** Parses a local `file:` URL or workspace-contained path link into `paseo/file` or `paseo/files` params. */
export function parseWorkspaceLink(href: string, workspaceRoot: string): ParsedWorkspaceLink | null {
  return parseLink(href, workspaceRoot, false) as ParsedWorkspaceLink | null;
}

/**
 * Like `parseWorkspaceLink`, but also accepts local files outside the workspace: `file:`
 * URLs, Windows drive paths, and POSIX paths that name a file (#111).
 */
export function parseChatFileLink(href: string, workspaceRoot: string): ParsedChatFileLink | null {
  return parseLink(href, workspaceRoot, true);
}

function parseLink(href: string, workspaceRoot: string, allowOutside: boolean): ParsedChatFileLink | null {
  const raw = href.trim();
  if (!raw || CONTROL_CHARS.test(raw)) return null;
  const trimmedRoot = workspaceRoot.trim();
  const windows = /^[A-Za-z]:(?:[\\/]|$)/.test(trimmedRoot);
  const root = canonicalAbsolute(trimmedRoot, windows);
  if (!root) return null;

  if (/^file:/i.test(raw)) {
    const fragment = LINE_FRAGMENT.exec(raw);
    const local = localUriPath(fragment ? raw.slice(0, fragment.index) : raw);
    if (!local) return null;
    const stripped = local.trailingSlash ? local.path.replace(/[/\\]+$/, "") : local.path;
    const target = canonicalAbsolute(stripped, windows);
    if (!target) return null;
    const lines = fragment ? toLineRange(fragment[1], fragment[2]) : {};
    return resolveContained(target, root, windows, local.trailingSlash, fragment !== null, lines, allowOutside ? "any" : "reject");
  }

  if (raw.startsWith("#") || raw.startsWith("//") || raw.startsWith("\\\\") || raw.includes("://") || raw.includes("?") || /^localhost:\d+/i.test(raw)) {
    return null;
  }
  if (NON_FILE_SCHEME.test(raw)) return null;

  let base = raw;
  let hasLine = false;
  let lines: Pick<ParsedFileLink, "lineStart" | "lineEnd"> = {};
  const fragment = LINE_FRAGMENT.exec(raw);
  if (fragment) {
    base = raw.slice(0, fragment.index);
    hasLine = true;
    lines = toLineRange(fragment[1], fragment[2]);
  } else {
    const hash = raw.indexOf("#");
    if (hash >= 0) base = raw.slice(0, hash);
  }
  if (!base) return null;

  if (!hasLine) {
    const suffix = COLON_LINES.exec(base) ?? PAREN_LINES.exec(base);
    if (suffix) {
      base = suffix[1];
      hasLine = true;
      lines = toLineRange(suffix[2], suffix[3]);
    }
  }
  if (!base || (URI_SCHEME.test(base) && !WINDOWS_DRIVE.test(base))) return null;

  const decoded = decodeOnce(base).normalize("NFC");
  if (!decoded || CONTROL_CHARS.test(decoded) || /^[/\\]{2}/.test(decoded)) return null;
  const normalized = decoded.replace(/\\/g, "/");
  if (normalized === "~" || normalized.startsWith("~/")) return null;
  const trailingSlash = normalized.endsWith("/");

  const isAbsolute = windows ? /^\/?[A-Za-z]:\//.test(normalized) : normalized.startsWith("/");
  if (!isAbsolute && (normalized.startsWith("/") || URI_SCHEME.test(normalized))) return null;
  if (isAbsolute) {
    const stripped = trailingSlash ? normalized.replace(/\/+$/, "") : normalized;
    const target = canonicalAbsolute(stripped, windows);
    if (!target) return null;
    return resolveContained(target, root, windows, trailingSlash, hasLine, lines, !allowOutside ? "reject" : windows ? "any" : "named");
  }

  if (normalized === "." || normalized === "./") return hasLine ? null : { kind: "directory" };
  const stack: string[] = [];
  for (const part of normalized.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (stack.length === 0) return null;
      stack.pop();
    } else stack.push(part);
  }
  if (stack.length === 0) return null;
  const path = stack.join("/");
  if (path === "~" || path.startsWith("~/")) return null;
  if (trailingSlash) return hasLine ? null : { kind: "directory", reveal: path };
  return { kind: "file", path, ...lines };
}

/** Parses a local `file:` URL or workspace-contained file path into `paseo/file` panel params. */
export function parseWorkspaceFileLink(href: string, workspaceRoot: string): ParsedFileLink | null {
  const parsed = parseWorkspaceLink(href, workspaceRoot);
  if (!parsed || parsed.kind !== "file") return null;
  const { path, lineStart, lineEnd } = parsed;
  return { path, ...(lineStart ? { lineStart } : {}), ...(lineEnd ? { lineEnd } : {}) };
}
