import { existsSync } from "node:fs";
import { win32 } from "node:path";

/** What `execFile` needs to start a CLI by name on this platform. */
export interface CommandLaunch {
  file: string;
  args: string[];
  /** Set for `cmd.exe`, whose command line this module has already quoted. */
  windowsVerbatimArguments?: boolean;
}

interface LaunchContext {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  exists?: (path: string) => boolean;
}

/**
 * Resolves a CLI such as `paseo`, `claude` or `codex` so `execFile` can start it.
 *
 * On Windows a globally installed npm CLI is a `.cmd` batch shim. `execFile("paseo")`
 * doesn't look at PATHEXT, so it fails with ENOENT, and since Node's CVE-2024-27980 fix
 * a `.cmd` can't be spawned without a shell. So on Windows this finds the file on PATH
 * and runs a `.cmd`/`.bat` through `cmd.exe /d /s /c` with every argument escaped for
 * cmd (the approach `cross-spawn` takes), instead of `shell: true`, which would pass
 * arguments unescaped. `.exe` files and every other platform run directly.
 */
export function commandLaunch(command: string, args: readonly string[], context: LaunchContext = {}): CommandLaunch {
  const platform = context.platform ?? process.platform;
  if (platform !== "win32") return { file: command, args: [...args] };
  const env = context.env ?? process.env;
  const resolved = resolveWindowsCommand(command, env, context.exists ?? existsSync);
  if (!resolved || !/\.(?:cmd|bat)$/i.test(resolved)) return { file: resolved ?? command, args: [...args] };
  // cmd.exe ends a command at a line break, so such an argument can't be passed safely.
  if (args.some((arg) => /[\r\n]/.test(arg))) throw new Error(`Can't pass a multi-line argument to ${resolved}.`);
  // npm's shims in node_modules/.bin pass %* through a second cmd parse, so they need metacharacters escaped twice.
  const doubleEscape = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i.test(resolved);
  const line = [escapeCommand(resolved), ...args.map((arg) => escapeArgument(arg, doubleEscape))].join(" ");
  return {
    file: envValue(env, "ComSpec") || "cmd.exe",
    args: ["/d", "/s", "/c", `"${line}"`],
    windowsVerbatimArguments: true,
  };
}

/** Finds a command on PATH the way cmd.exe does, trying each PATHEXT extension. */
export function resolveWindowsCommand(command: string, env: NodeJS.ProcessEnv, exists: (path: string) => boolean): string | null {
  const extensions = (envValue(env, "PATHEXT") || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  const candidates = (base: string) => (win32.extname(base) ? [base, ...extensions.map((ext) => base + ext)] : extensions.map((ext) => base + ext));
  if (win32.isAbsolute(command) || /[\\/]/.test(command)) return candidates(command).find(exists) ?? null;
  for (const dir of (envValue(env, "PATH") || "").split(";")) {
    const folder = dir.trim().replace(/^"(.*)"$/, "$1");
    if (!folder) continue;
    const found = candidates(win32.join(folder, command)).find(exists);
    if (found) return found;
  }
  return null;
}

/** Windows environment names are case-insensitive (`Path`, `PATH`, `ComSpec`). */
function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const key = Object.keys(env).find((entry) => entry.toUpperCase() === name.toUpperCase());
  return key === undefined ? undefined : env[key];
}

const CMD_META = /([()\][%!^"`<>&|;, *?])/g;

function escapeCommand(command: string): string {
  return command.replace(CMD_META, "^$1");
}

function escapeArgument(arg: string, doubleEscape: boolean): string {
  // Quote for the program's own argv parser: double the backslashes before a quote
  // (and before the closing quote), and escape the quote itself.
  let quoted = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1");
  quoted = `"${quoted}"`.replace(CMD_META, "^$1");
  return doubleEscape ? quoted.replace(CMD_META, "^$1") : quoted;
}
