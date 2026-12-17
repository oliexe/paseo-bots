import { describe, expect, it } from "vitest";
import { commandLaunch, resolveWindowsCommand } from "../server/command";

const NPM = "C:\\Users\\me\\AppData\\Roaming\\npm";
const files = (...paths: string[]) => (path: string) => paths.some((entry) => entry.toLowerCase() === path.toLowerCase());
const windows = (exists: (path: string) => boolean, env: NodeJS.ProcessEnv = { Path: `C:\\Windows\\system32;${NPM}`, PATHEXT: ".COM;.EXE;.BAT;.CMD" }) =>
  ({ platform: "win32" as const, env: { ComSpec: "C:\\Windows\\system32\\cmd.exe", ...env }, exists });

describe("commandLaunch", () => {
  it("runs the command as is on macOS and Linux", () => {
    expect(commandLaunch("paseo", ["daemon", "status"], { platform: "darwin" })).toEqual({ file: "paseo", args: ["daemon", "status"] });
    expect(commandLaunch("paseo", ["--version"], { platform: "linux" })).toEqual({ file: "paseo", args: ["--version"] });
  });

  // #73: the global npm `paseo` on Windows is paseo.cmd, which execFile("paseo") can't start.
  it("runs an npm .cmd shim on Windows through cmd.exe with escaped arguments", () => {
    const home = "C:\\Users\\me\\.paseo";
    const launch = commandLaunch("paseo", ["daemon", "status", "--json", "--home", home], windows(files(`${NPM}\\paseo`, `${NPM}\\paseo.cmd`)));
    expect(launch).toEqual({
      file: "C:\\Windows\\system32\\cmd.exe",
      args: ["/d", "/s", "/c", `"C:\\Users\\me\\AppData\\Roaming\\npm\\paseo.CMD ^"daemon^" ^"status^" ^"--json^" ^"--home^" ^"C:\\Users\\me\\.paseo^""`],
      windowsVerbatimArguments: true,
    });
  });

  it("escapes cmd metacharacters and quotes so an argument can't run a command", () => {
    const launch = commandLaunch("claude", ["--settings", '{"disableAllHooks":true}', "a & calc.exe", "%PATH%"], windows(files(`${NPM}\\claude.cmd`)));
    const line = launch.args[3]!;
    expect(line).toContain('^"{\\^"disableAllHooks\\^":true}^"');
    expect(line).toContain('^"a^ ^&^ calc.exe^"');
    expect(line).toContain('^"^%PATH^%^"');
    expect(line).not.toMatch(/[^^]&/);
  });

  it("escapes twice for shims in node_modules/.bin", () => {
    const shim = "C:\\work\\node_modules\\.bin\\codex.cmd";
    const launch = commandLaunch(shim, ["a&b"], windows(files(shim)));
    expect(launch.args[3]).toContain('^^^"a^^^&b^^^"');
  });

  it("doubles backslashes before a quote and at the end of an argument", () => {
    const launch = commandLaunch("paseo", ['C:\\dir\\', 'say \\"hi\\"'], windows(files(`${NPM}\\paseo.cmd`)));
    expect(launch.args[3]).toContain('^"C:\\dir\\\\^"');
    expect(launch.args[3]).toContain('^"say^ \\\\\\^"hi\\\\\\^"^"');
  });

  it("refuses a multi-line argument to a .cmd shim", () => {
    expect(() => commandLaunch("paseo", ["a\nb"], windows(files(`${NPM}\\paseo.cmd`)))).toThrow(/multi-line/);
  });

  it("runs an .exe found on PATH directly", () => {
    const exe = "C:\\Program Files\\Paseo\\bin\\paseo.exe";
    const launch = commandLaunch("paseo", ["--version"], windows(files(exe, `${NPM}\\paseo.cmd`), { PATH: "C:\\Program Files\\Paseo\\bin;" + NPM }));
    expect(launch).toEqual({ file: "C:\\Program Files\\Paseo\\bin\\paseo.EXE", args: ["--version"] });
  });

  it("leaves a command it can't find to execFile, which reports ENOENT", () => {
    expect(commandLaunch("gemini", ["--version"], windows(files()))).toEqual({ file: "gemini", args: ["--version"] });
  });
});

describe("resolveWindowsCommand", () => {
  it("tries PATHEXT in order, skips the extensionless sh shim and handles quoted PATH entries", () => {
    const exists = files(`${NPM}\\paseo`, `${NPM}\\paseo.ps1`, `${NPM}\\paseo.cmd`);
    expect(resolveWindowsCommand("paseo", { PATH: `"${NPM}";C:\\other`, PATHEXT: ".EXE;.CMD" }, exists)).toBe(`${NPM}\\paseo.CMD`);
  });

  it("uses the default PATHEXT and keeps an explicit extension", () => {
    expect(resolveWindowsCommand("paseo", { Path: NPM }, files(`${NPM}\\paseo.cmd`))).toBe(`${NPM}\\paseo.CMD`);
    expect(resolveWindowsCommand(`${NPM}\\paseo.cmd`, {}, files(`${NPM}\\paseo.cmd`))).toBe(`${NPM}\\paseo.cmd`);
  });
});
