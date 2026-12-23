import { describe, expect, it, vi } from "vitest";
import {
  createCustomChatLinkHandlers,
  CUSTOM_CHAT_TEST_ID,
  NATIVE_CHAT_TEST_ID,
  type ActiveChatFileContext,
  type FileLinkEvent,
  type FileLinkNode,
  type WorkspaceLayoutHandle,
} from "../client/file-link-click";

type StubNode = FileLinkNode & {
  tag?: string;
  href?: string | null;
  testId?: string;
  parent?: StubNode | null;
};

function makeNode(opts: { tag?: string; href?: string | null; testId?: string; parent?: StubNode | null }): StubNode {
  const node: StubNode = {
    tag: opts.tag,
    href: opts.href ?? null,
    testId: opts.testId,
    parent: opts.parent ?? null,
    getAttribute(name) {
      return name === "href" ? node.href ?? null : null;
    },
    closest(selector) {
      let current: StubNode | null | undefined = node;
      while (current) {
        if (selector === "a[href]" && current.tag === "a" && current.href !== null) return current;
        const match = /^\[data-testid="([^"]+)"\]$/.exec(selector);
        if (match && current.testId === match[1]) return current;
        current = current.parent;
      }
      return null;
    },
  };
  return node;
}

function makeEvent(target: FileLinkNode | null, overrides: Partial<FileLinkEvent> = {}) {
  const preventDefault = vi.fn();
  const stopPropagation = vi.fn();
  const event: FileLinkEvent = {
    target,
    preventDefault,
    stopPropagation,
    button: 0,
    isTrusted: true,
    ...overrides,
  };
  return { event, preventDefault, stopPropagation };
}

function setup(options: {
  ctx?: ActiveChatFileContext | null;
  layout?: WorkspaceLayoutHandle | null;
} = {}) {
  const ctx: ActiveChatFileContext | null = options.ctx === undefined
    ? { workspaceId: "ws-1", cwd: "/Users/alice/project", serverId: "srv-1" }
    : options.ctx;
  const open = vi.fn();
  const show = vi.fn();
  const layout: WorkspaceLayoutHandle | null = options.layout === undefined
    ? { open, explorer: { show } }
    : options.layout;
  const openWorkspace = vi.fn();
  const toastError = vi.fn();
  const paneNodes = new Set<unknown>();
  const pane = { contains: (node: unknown) => paneNodes.has(node) };

  const handlers = createCustomChatLinkHandlers({
    getPane: () => pane,
    getContext: () => ctx,
    getActions: () => ({
      getLayout: () => layout,
      openWorkspace,
      toast: { error: toastError },
      cannotOpen: "Can't open this file here",
    }),
  });

  const addInContainer = (testId: string | undefined, href: string) => {
    const container = makeNode({ testId });
    const anchor = makeNode({ tag: "a", href, parent: container });
    const text = makeNode({ parent: anchor });
    paneNodes.add(anchor);
    paneNodes.add(text);
    return { container, anchor, text };
  };

  return { handlers, open, show, openWorkspace, toastError, addInContainer };
}

describe("createCustomChatLinkHandlers", () => {
  it("never intercepts links inside native AgentChat", () => {
    const { handlers, open, toastError, addInContainer } = setup({ ctx: null });
    const inWorkspace = addInContainer(NATIVE_CHAT_TEST_ID, "file:///Users/alice/project/src/a.ts");
    const outsideWorkspace = addInContainer(NATIVE_CHAT_TEST_ID, "file:///etc/hosts");

    for (const target of [inWorkspace.text, outsideWorkspace.anchor]) {
      const click = makeEvent(target);
      handlers.onClick(click.event);
      expect(click.preventDefault).not.toHaveBeenCalled();
      expect(click.stopPropagation).not.toHaveBeenCalled();

      const aux = makeEvent(target);
      handlers.blockDefault(aux.event);
      expect(aux.preventDefault).not.toHaveBeenCalled();
      expect(aux.stopPropagation).not.toHaveBeenCalled();
    }
    expect(open).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("ignores links outside bots-custom-chat (sidebar/settings/library/TeamMap)", () => {
    const { handlers, open, toastError, addInContainer } = setup();
    const fileLink = addInContainer("bots-sidebar", "file:///Users/alice/project/src/a.ts");
    const relLink = addInContainer(undefined, "src/a.ts");

    for (const target of [fileLink.anchor, relLink.anchor]) {
      const click = makeEvent(target);
      handlers.onClick(click.event);
      expect(click.preventDefault).not.toHaveBeenCalled();
      expect(click.stopPropagation).not.toHaveBeenCalled();
    }
    expect(open).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("opens in-workspace file://, relative, and absolute file links in paseo/file", () => {
    const { handlers, open, show, openWorkspace, toastError, addInContainer } = setup();
    const cases = [
      {
        href: "file:///Users/alice/project/src/router.ts#L9-L17",
        params: { path: "src/router.ts", lineStart: 9, lineEnd: 17 },
      },
      {
        href: "./src/router.ts:12",
        params: { path: "src/router.ts", lineStart: 12 },
      },
      {
        href: "/Users/alice/project/README.md#usage",
        params: { path: "README.md" },
      },
    ];

    for (const testCase of cases) {
      const { text } = addInContainer(CUSTOM_CHAT_TEST_ID, testCase.href);
      const click = makeEvent(text);
      handlers.onClick(click.event);
      expect(click.preventDefault).toHaveBeenCalledTimes(1);
      expect(click.stopPropagation).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenLastCalledWith({ panelId: "paseo/file", params: testCase.params });
      expect(openWorkspace).toHaveBeenLastCalledWith({ workspaceId: "ws-1", serverId: "srv-1" });
    }
    expect(show).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("opens in-workspace directory links in paseo/files and shows the explorer", () => {
    const { handlers, open, show, openWorkspace, toastError, addInContainer } = setup();
    const cases = [
      { href: "file:///Users/alice/project/docs/", params: { reveal: "docs" } },
      { href: "docs/", params: { reveal: "docs" } },
      { href: ".", params: {} },
    ];

    for (const testCase of cases) {
      const { anchor } = addInContainer(CUSTOM_CHAT_TEST_ID, testCase.href);
      const click = makeEvent(anchor);
      handlers.onClick(click.event);
      expect(click.preventDefault).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenLastCalledWith({ panelId: "paseo/files", params: testCase.params });
      expect(openWorkspace).toHaveBeenLastCalledWith({ workspaceId: "ws-1", serverId: "srv-1" });
    }
    expect(show).toHaveBeenCalledTimes(3);
    expect(toastError).not.toHaveBeenCalled();
  });

  it("leaves external links, anchors, and Paseo web internal routes untouched", () => {
    const { handlers, open, toastError, addInContainer } = setup();
    const untouched = [
      "https://example.com",
      "mailto:alice@example.com",
      "paseo://h/local/agent/123",
      "#section",
      "/h/local/agent/123",
      "/settings",
    ];

    for (const href of untouched) {
      const { anchor } = addInContainer(CUSTOM_CHAT_TEST_ID, href);
      const click = makeEvent(anchor);
      handlers.onClick(click.event);
      expect(click.preventDefault, href).not.toHaveBeenCalled();
      expect(click.stopPropagation, href).not.toHaveBeenCalled();

      const drag = makeEvent(anchor);
      handlers.blockDefault(drag.event);
      expect(drag.preventDefault, href).not.toHaveBeenCalled();
    }
    expect(open).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("opens files outside the workspace by absolute path (#111)", () => {
    const { handlers, open, openWorkspace, toastError, addInContainer } = setup();
    const cases = [
      { href: "file:///etc/hosts", params: { path: "/etc/hosts" } },
      { href: "/Users/alice/other/out/clip.mp4", params: { path: "/Users/alice/other/out/clip.mp4" } },
      { href: "/Users/alice/other/src/main.ts:12", params: { path: "/Users/alice/other/src/main.ts", lineStart: 12 } },
    ];
    for (const testCase of cases) {
      const click = makeEvent(addInContainer(CUSTOM_CHAT_TEST_ID, testCase.href).anchor);
      handlers.onClick(click.event);
      expect(click.preventDefault, testCase.href).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenLastCalledWith({ panelId: "paseo/file", params: testCase.params });
      expect(openWorkspace).toHaveBeenLastCalledWith({ workspaceId: "ws-1", serverId: "srv-1" });
    }
    expect(toastError).not.toHaveBeenCalled();
  });

  it("cancels and toasts for outside-workspace folders, remote-host file://, or missing workspaceLayout", () => {
    const outside = setup();
    const outsideClick = makeEvent(outside.addInContainer(CUSTOM_CHAT_TEST_ID, "file:///etc/").anchor);
    outside.handlers.onClick(outsideClick.event);
    expect(outsideClick.preventDefault).toHaveBeenCalledTimes(1);
    expect(outside.open).not.toHaveBeenCalled();
    expect(outside.toastError).toHaveBeenCalledWith("Can't open this file here");

    const remote = setup({ ctx: null });
    const remoteClick = makeEvent(remote.addInContainer(CUSTOM_CHAT_TEST_ID, "file:///Users/alice/project/a.ts").anchor);
    remote.handlers.onClick(remoteClick.event);
    expect(remoteClick.preventDefault).toHaveBeenCalledTimes(1);
    expect(remote.open).not.toHaveBeenCalled();
    expect(remote.toastError).toHaveBeenCalledWith("Can't open this file here");

    const oldApp = setup({ layout: null });
    const oldClick = makeEvent(oldApp.addInContainer(CUSTOM_CHAT_TEST_ID, "src/a.ts").anchor);
    oldApp.handlers.onClick(oldClick.event);
    expect(oldClick.preventDefault).toHaveBeenCalledTimes(1);
    expect(oldApp.open).not.toHaveBeenCalled();
    expect(oldApp.toastError).toHaveBeenCalledWith("Can't open this file here");
  });

  it("ignores modifier, non-primary, untrusted, and already-prevented clicks while still blocking auxclick/dragstart", () => {
    const { handlers, open, toastError, addInContainer } = setup();
    const { anchor } = addInContainer(CUSTOM_CHAT_TEST_ID, "file:///Users/alice/project/src/a.ts");

    for (const overrides of [
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
      { isTrusted: false },
      { defaultPrevented: true },
    ]) {
      const click = makeEvent(anchor, overrides);
      handlers.onClick(click.event);
      expect(click.preventDefault).toHaveBeenCalledTimes(1);
      expect(click.stopPropagation).toHaveBeenCalledTimes(1);
    }
    expect(open).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();

    const rel = addInContainer(CUSTOM_CHAT_TEST_ID, "src/a.ts").anchor;
    const aux = makeEvent(rel);
    handlers.blockDefault(aux.event);
    expect(aux.preventDefault).toHaveBeenCalledTimes(1);
    expect(aux.stopPropagation).toHaveBeenCalledTimes(1);
  });
});
