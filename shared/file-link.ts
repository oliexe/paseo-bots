export type ParsedFileLink = {
  path: string;
  lineStart?: number;
  lineEnd?: number;
};

const LINE_FRAGMENT = /#L(\d{1,9})(?:C\d{1,9})?(?:-L?(\d{1,9})(?:C\d{1,9})?)?$/i;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

const decodeOnce = (value: string) =>
  value.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try { return decodeURIComponent(run); } catch { return run; }
  });

function localUriPath(uri: string): string | null {
  if (!/^file:[/\\]/i.test(uri) || /^file:[/\\]{2}(?![/\\]|localhost(?:[/\\]|$))/i.test(uri)) return null;
  try {
    const url = new URL(uri.replace(/#/g, "%23").replace(/\?/g, "%3F"));
    if (url.protocol !== "file:" || url.username || url.password || url.port) return null;
    if (url.hostname && url.hostname.toLowerCase() !== "localhost") return null;
    const path = decodeOnce(url.pathname).normalize("NFC");
    return !path || CONTROL_CHARS.test(path) || /^[/\\]{2}/.test(path) || /[/\\]$/.test(path) ? null : path;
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

/** Parses a local `file:` URL inside `workspaceRoot` into `paseo/file` panel params. */
export function parseWorkspaceFileLink(href: string, workspaceRoot: string): ParsedFileLink | null {
  const raw = href.trim();
  const fragment = LINE_FRAGMENT.exec(raw);
  const decoded = localUriPath(fragment ? raw.slice(0, fragment.index) : raw);
  if (!decoded) return null;
  const windows = /^[A-Za-z]:(?:[\\/]|$)/.test(workspaceRoot.trim());
  const root = canonicalAbsolute(workspaceRoot.trim(), windows);
  const target = canonicalAbsolute(decoded, windows);
  if (!root || !target) return null;
  const rootPrefix = `${root}/`;
  const inside = windows ? target.toLowerCase().startsWith(rootPrefix.toLowerCase()) : target.startsWith(rootPrefix);
  if (!inside) return null;
  const path = target.slice(rootPrefix.length);
  if (!path || path === "~" || path.startsWith("~/")) return null;
  const start = fragment ? Number(fragment[1]) : 0;
  const end = fragment?.[2] !== undefined ? Number(fragment[2]) : 0;
  const lineStart = start >= 1 ? start : undefined;
  const lineEnd = lineStart !== undefined && end >= lineStart ? end : undefined;
  return { path, ...(lineStart ? { lineStart } : {}), ...(lineEnd ? { lineEnd } : {}) };
}
