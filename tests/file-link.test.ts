import { describe, expect, it } from "vitest";
import { parseWorkspaceFileLink } from "../shared/file-link";

describe("parseWorkspaceFileLink", () => {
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
