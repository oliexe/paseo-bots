import { describe, expect, it } from "vitest";
import { parseChatFileLink, parseWorkspaceFileLink, parseWorkspaceLink } from "../shared/file-link";

describe("parseWorkspaceFileLink", () => {
  it("does not reinterpret foreign absolute paths as relative links", () => {
    expect(parseWorkspaceLink("/settings", "C:/ws")).toBeNull();
    expect(parseWorkspaceLink("C:/file.txt", "/ws")).toBeNull();
    expect(parseWorkspaceLink("C%3A/file.txt", "/ws")).toBeNull();
  });

  it("converts Windows file:/// and file://localhost/ links inside the workspace to relative paths", () => {
    const root = "C:\\Users\\alice\\.paseo\\plugin-data\\paseo-bots\\shared\\Bots\\bot-1";
    expect(
      parseWorkspaceFileLink(
        "file:///C:/Users/alice/.paseo/plugin-data/paseo-bots/shared/Bots/bot-1/examples/router.ts#L9-L17",
        root,
      ),
    ).toEqual({ path: "examples/router.ts", lineStart: 9, lineEnd: 17 });

    expect(
      parseWorkspaceFileLink(
        "file://LOCALHOST/c:/users/alice/.paseo/plugin-data/paseo-bots/shared/Bots/bot-1/examples/router.ts#L19C3-L26C5",
        root,
      ),
    ).toEqual({ path: "examples/router.ts", lineStart: 19, lineEnd: 26 });
  });

  it("handles POSIX paths, NFC/NFD normalization, encoded spaces, #, ?, bare %, and normal files like id_generator.ts and .env.example", () => {
    const root = "/Users/alice/project";
    expect(parseWorkspaceFileLink("file:///Users/alice/project/docs/my%20100%.md#L5", root)).toEqual({
      path: "docs/my 100%.md",
      lineStart: 5,
    });
    expect(parseWorkspaceFileLink("file://localhost/Users/alice/project/src/a#b.txt#L12-L18", root)).toEqual({
      path: "src/a#b.txt",
      lineStart: 12,
      lineEnd: 18,
    });
    expect(parseWorkspaceFileLink("file:///Users/alice/project/src/a?b.txt", root)).toEqual({
      path: "src/a?b.txt",
    });
    expect(parseWorkspaceFileLink("file:///Users/alice/project/src/id_generator.ts", root)).toEqual({
      path: "src/id_generator.ts",
    });
    expect(parseWorkspaceFileLink("file:///Users/alice/project/.env.example", root)).toEqual({
      path: ".env.example",
    });
    expect(parseWorkspaceFileLink("file:///Users/alice/caf\u0065\u0301/readme.md", "/Users/alice/caf\u00e9")).toEqual({
      path: "readme.md",
    });
  });

  it("normalizes out-of-range or reversed #L fragments", () => {
    const root = "/Users/alice/project";
    expect(parseWorkspaceFileLink("file:///Users/alice/project/a.ts#L0", root)).toEqual({ path: "a.ts" });
    expect(parseWorkspaceFileLink("file:///Users/alice/project/a.ts#L20-L10", root)).toEqual({
      path: "a.ts",
      lineStart: 20,
    });
  });

  it("rejects paths outside the workspace, sibling prefixes, trailing-slash directories, root workspaces, and leading ~", () => {
    expect(parseWorkspaceFileLink("file:///etc/hosts", "/Users/alice/project")).toBeNull();
    expect(parseWorkspaceFileLink("file:///Users/alice/project/../other/secret.ts", "/Users/alice/project")).toBeNull();
    expect(parseWorkspaceFileLink("file:///Users/alice/project-other/a.ts", "/Users/alice/project")).toBeNull();
    expect(parseWorkspaceFileLink("file:///Users/alice/project/docs/", "/Users/alice/project")).toBeNull();
    expect(parseWorkspaceFileLink("file:///Users/alice/project", "/Users/alice/project")).toBeNull();
    expect(parseWorkspaceFileLink("file:///etc/hosts", "/")).toBeNull();
    expect(parseWorkspaceFileLink("file:///C:/Windows/System32/drivers/etc/hosts", "C:\\")).toBeNull();
    expect(parseWorkspaceFileLink("file:///Users/alice/project/~/Desktop/notes.txt", "/Users/alice/project")).toBeNull();
  });

  it("rejects remote authorities, UNC paths, encoded-backslash escapes, and control characters", () => {
    const winRoot = "C:\\Work\\App";
    expect(parseWorkspaceFileLink("file://evil.example/share/a.txt", winRoot)).toBeNull();
    expect(parseWorkspaceFileLink("file://evil.example@SSL/DavWWWRoot/a.txt", winRoot)).toBeNull();
    expect(parseWorkspaceFileLink("file:///%5C%5Cevil.example%5Cshare%5Ca.txt", winRoot)).toBeNull();
    expect(parseWorkspaceFileLink("file:///%2F%2Fevil.example/share/a.txt", "/work/app")).toBeNull();
    expect(parseWorkspaceFileLink("file:///C:/Work/App/a%00.txt", winRoot)).toBeNull();
    expect(parseWorkspaceFileLink("file:///work/app/sub%5C..%5C..%5Cetc/passwd", "/work/app")).toBeNull();
    expect(parseWorkspaceFileLink("file:work/app/a.ts", "/work/app")).toBeNull();
  });
});

describe("parseWorkspaceLink", () => {
  const posixRoot = "/Users/alice/project";
  const winRoot = "C:\\Work\\App";

  it("parses file:// file links as kind: file", () => {
    expect(parseWorkspaceLink("file:///Users/alice/project/src/router.ts#L9-L17", posixRoot)).toEqual({
      kind: "file",
      path: "src/router.ts",
      lineStart: 9,
      lineEnd: 17,
    });
    expect(parseWorkspaceLink("file:///C:/Work/App/src/router.ts#L19C3-L26C5", winRoot)).toEqual({
      kind: "file",
      path: "src/router.ts",
      lineStart: 19,
      lineEnd: 26,
    });
    expect(parseWorkspaceLink("file:///Users/alice/project/src/a#b.txt#L12-L18", posixRoot)).toEqual({
      kind: "file",
      path: "src/a#b.txt",
      lineStart: 12,
      lineEnd: 18,
    });
    expect(parseWorkspaceLink("file:///Users/alice/project/src/a?b.txt", posixRoot)).toEqual({
      kind: "file",
      path: "src/a?b.txt",
    });
    expect(parseWorkspaceLink("file:///Users/alice/project/docs/my%20100%.md#L5", posixRoot)).toEqual({
      kind: "file",
      path: "docs/my 100%.md",
      lineStart: 5,
    });
    expect(parseWorkspaceLink("file:///Users/alice/caf\u0065\u0301/readme.md", "/Users/alice/caf\u00e9")).toEqual({
      kind: "file",
      path: "readme.md",
    });
  });

  it("parses relative file paths with #L, colon, paren, heading anchors, and percent encoding", () => {
    expect(parseWorkspaceLink("src/router.ts", posixRoot)).toEqual({ kind: "file", path: "src/router.ts" });
    expect(parseWorkspaceLink("./src/router.ts#L9-L17", posixRoot)).toEqual({
      kind: "file",
      path: "src/router.ts",
      lineStart: 9,
      lineEnd: 17,
    });
    expect(parseWorkspaceLink("src/router.ts:9", posixRoot)).toEqual({
      kind: "file",
      path: "src/router.ts",
      lineStart: 9,
    });
    expect(parseWorkspaceLink("src/router.ts:9-17", posixRoot)).toEqual({
      kind: "file",
      path: "src/router.ts",
      lineStart: 9,
      lineEnd: 17,
    });
    expect(parseWorkspaceLink("src/router.ts:9:3-17:5", posixRoot)).toEqual({
      kind: "file",
      path: "src/router.ts",
      lineStart: 9,
      lineEnd: 17,
    });
    expect(parseWorkspaceLink("src/router.ts(9)", posixRoot)).toEqual({
      kind: "file",
      path: "src/router.ts",
      lineStart: 9,
    });
    expect(parseWorkspaceLink("src/router.ts(9,3-17,5)", posixRoot)).toEqual({
      kind: "file",
      path: "src/router.ts",
      lineStart: 9,
      lineEnd: 17,
    });
    expect(parseWorkspaceLink("docs/my%20file.md", posixRoot)).toEqual({
      kind: "file",
      path: "docs/my file.md",
    });
    expect(parseWorkspaceLink("README.md#usage", posixRoot)).toEqual({
      kind: "file",
      path: "README.md",
    });
    expect(parseWorkspaceLink("src/router.ts:20-10", posixRoot)).toEqual({
      kind: "file",
      path: "src/router.ts",
      lineStart: 20,
    });
  });

  it("parses workspace-contained POSIX and Windows absolute path links", () => {
    expect(parseWorkspaceLink("/Users/alice/project/src/app.ts#L10-L20", posixRoot)).toEqual({
      kind: "file",
      path: "src/app.ts",
      lineStart: 10,
      lineEnd: 20,
    });
    expect(parseWorkspaceLink("/Users/alice/project/src/app.ts:10", posixRoot)).toEqual({
      kind: "file",
      path: "src/app.ts",
      lineStart: 10,
    });
    expect(parseWorkspaceLink("C:\\Work\\App\\src\\app.ts:10-20", winRoot)).toEqual({
      kind: "file",
      path: "src/app.ts",
      lineStart: 10,
      lineEnd: 20,
    });
    expect(parseWorkspaceLink("c:/work/app/src/app.ts#L5", winRoot)).toEqual({
      kind: "file",
      path: "src/app.ts",
      lineStart: 5,
    });
  });

  it("routes workspace-contained directory links to kind: directory and rejects line ranges on them", () => {
    expect(parseWorkspaceLink("file:///Users/alice/project/docs/", posixRoot)).toEqual({
      kind: "directory",
      reveal: "docs",
    });
    expect(parseWorkspaceLink("file:///Users/alice/project/", posixRoot)).toEqual({ kind: "directory" });
    expect(parseWorkspaceLink("file:///Users/alice/project", posixRoot)).toEqual({ kind: "directory" });
    expect(parseWorkspaceLink("docs/", posixRoot)).toEqual({ kind: "directory", reveal: "docs" });
    expect(parseWorkspaceLink("./docs/", posixRoot)).toEqual({ kind: "directory", reveal: "docs" });
    expect(parseWorkspaceLink(".", posixRoot)).toEqual({ kind: "directory" });
    expect(parseWorkspaceLink("./", posixRoot)).toEqual({ kind: "directory" });
    expect(parseWorkspaceLink("file:///C:/Work/App/src/", winRoot)).toEqual({
      kind: "directory",
      reveal: "src",
    });
    expect(parseWorkspaceLink("src\\", winRoot)).toEqual({ kind: "directory", reveal: "src" });

    expect(parseWorkspaceLink("file:///Users/alice/project/docs/#L1", posixRoot)).toBeNull();
    expect(parseWorkspaceLink("file:///Users/alice/project#L1", posixRoot)).toBeNull();
    expect(parseWorkspaceLink("docs/#L1", posixRoot)).toBeNull();
    expect(parseWorkspaceLink("docs/:10", posixRoot)).toBeNull();
    expect(parseWorkspaceLink(".#L1", posixRoot)).toBeNull();
  });

  it("rejects external URLs, anchors, localhost ports, queries, Paseo web routes, escapes, root workspaces, and unsafe schemes", () => {
    const rejected = [
      "https://example.com/a.ts",
      "http://example.com",
      "paseo://h/local/agent/123",
      "mailto:alice@example.com",
      "tel:123456",
      "tel:+15551234",
      "javascript:alert(1)",
      "vscode://file/Users/alice/project/a.ts",
      "//example.com/a.ts",
      "\\\\evil.example\\share\\a.ts",
      "#section",
      "localhost:3000",
      "docs/a.ts?foo=1",
      "/h/local/agent/123",
      "/settings",
      "/etc/hosts",
      "../other/secret.ts",
      "../../etc/passwd",
      "/Users/alice/project-other/a.ts",
      "~/Desktop/notes.txt",
      "file://evil.example/share/a.txt",
      "file:///%5C%5Cevil.example%5Cshare%5Ca.txt",
      "sub%5C..%5C..%5Cetc/passwd",
      "src/a\u0000.ts",
      "src/a%00.ts",
    ];
    for (const href of rejected) {
      expect(parseWorkspaceLink(href, posixRoot), href).toBeNull();
    }
    expect(parseWorkspaceLink("src/a.ts", "/")).toBeNull();
    expect(parseWorkspaceLink("src/a.ts", "C:\\")).toBeNull();
  });
});

describe("parseChatFileLink", () => {
  const posixRoot = "/Users/alice/project";
  const winRoot = "C:\\Work\\App";

  it("keeps workspace links as they are", () => {
    expect(parseChatFileLink("src/a.ts:3", posixRoot)).toEqual({ kind: "file", path: "src/a.ts", lineStart: 3 });
    expect(parseChatFileLink("docs/", posixRoot)).toEqual({ kind: "directory", reveal: "docs" });
  });

  it("returns absolute paths for local files outside the workspace", () => {
    expect(parseChatFileLink("file:///etc/hosts", posixRoot)).toEqual({ kind: "outside-file", path: "/etc/hosts" });
    expect(parseChatFileLink("file:///Users/alice/other/a.ts#L4-L9", posixRoot)).toEqual({ kind: "outside-file", path: "/Users/alice/other/a.ts", lineStart: 4, lineEnd: 9 });
    expect(parseChatFileLink("/Users/alice/other/out/clip.mp4", posixRoot)).toEqual({ kind: "outside-file", path: "/Users/alice/other/out/clip.mp4" });
    expect(parseChatFileLink("/Users/alice/project-other/Makefile:7", posixRoot)).toEqual({ kind: "outside-file", path: "/Users/alice/project-other/Makefile", lineStart: 7 });
    expect(parseChatFileLink("D:\\project\\out\\clip.mp4", winRoot)).toEqual({ kind: "outside-file", path: "D:/project/out/clip.mp4" });
    expect(parseChatFileLink("file:///D:/project/out/clip.mp4", winRoot)).toEqual({ kind: "outside-file", path: "D:/project/out/clip.mp4" });
    expect(parseChatFileLink("D:\\project\\README", winRoot)).toEqual({ kind: "outside-file", path: "D:/project/README" });
  });

  it("marks local folders outside the workspace as unavailable", () => {
    expect(parseChatFileLink("file:///etc/", posixRoot)).toEqual({ kind: "unavailable" });
    expect(parseChatFileLink("D:\\project\\out\\", winRoot)).toEqual({ kind: "unavailable" });
  });

  it("leaves Paseo web routes, bare names, home paths and remote links alone", () => {
    for (const href of ["/settings", "/h/local/agent/123", "/etc/hosts", "/Users/alice/other/", "~/notes.md", "https://example.com/a.ts", "file://evil.example/share/a.txt", "//example.com/a.ts", "/Users/alice/.bashrc"]) {
      expect(parseChatFileLink(href, posixRoot), href).toBeNull();
    }
    expect(parseChatFileLink("C:/file.txt", posixRoot)).toBeNull();
    expect(parseChatFileLink("/settings", winRoot)).toBeNull();
  });

  it("still rejects escapes and unsafe input", () => {
    expect(parseChatFileLink("file:///%5C%5Cevil.example%5Cshare%5Ca.txt", posixRoot)).toBeNull();
    expect(parseChatFileLink("/Users/alice/a%00.txt", posixRoot)).toBeNull();
    expect(parseChatFileLink("/../../etc/passwd.txt", posixRoot)).toBeNull();
  });
});
