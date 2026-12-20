import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChatSeen } from "../client/useChatSeen";

const seen = vi.fn(async () => {});
vi.mock("@getpaseo/plugin/client", () => ({ useRpc: () => seen }));
vi.mock("react-native", () => ({ Platform: { OS: "web" } }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReactTestRenderer;
let reportActivity: () => void;
let win: EventTarget;
let doc: EventTarget & { visibilityState: string };

function Harness({ id = "a", local = true, visible = true, loaded = true }: {
  id?: string | null;
  local?: boolean;
  visible?: boolean;
  loaded?: boolean;
}) {
  reportActivity = useChatSeen(id, local, visible, false, loaded);
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  seen.mockClear();
  win = new EventTarget();
  doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  act(() => { root = create(<Harness />); });
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useChatSeen", () => {
  it("reports on focus and return to a visible document, then removes both listeners", () => {
    expect(seen).toHaveBeenCalledExactlyOnceWith({ agentIds: ["a"], visible: true });
    seen.mockClear();
    win.dispatchEvent(new Event("focus"));
    expect(seen).toHaveBeenCalledExactlyOnceWith({ agentIds: ["a"], visible: true });

    vi.advanceTimersByTime(1_000);
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("focus"));
    expect(seen).toHaveBeenCalledTimes(1);
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(seen).toHaveBeenCalledTimes(2);
    expect(seen).toHaveBeenLastCalledWith({ agentIds: ["a"], visible: true });

    act(() => root.unmount());
    expect(seen).toHaveBeenLastCalledWith({ agentIds: ["a"], visible: false });
    seen.mockClear();
    vi.advanceTimersByTime(1_000);
    win.dispatchEvent(new Event("focus"));
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(seen).not.toHaveBeenCalled();
  });

  it("shares a throttle across composer and window events for the current chat", () => {
    seen.mockClear();
    reportActivity();
    expect(seen).toHaveBeenCalledExactlyOnceWith({ agentIds: ["a"], visible: true });
    act(() => root.update(<Harness />));
    vi.advanceTimersByTime(999);
    reportActivity();
    win.dispatchEvent(new Event("focus"));
    expect(seen).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    reportActivity();
    expect(seen).toHaveBeenCalledTimes(2);

    act(() => root.update(<Harness id="b" />));
    seen.mockClear();
    reportActivity();
    expect(seen).toHaveBeenCalledExactlyOnceWith({ agentIds: ["b"], visible: true });
  });

  it.each([{ visible: false }, { local: false }, { loaded: false }, { id: null }])("ignores activity with %j", (props) => {
    act(() => root.update(<Harness {...props} />));
    expect(seen).toHaveBeenLastCalledWith({ agentIds: ["a"], visible: false });
    seen.mockClear();
    win.dispatchEvent(new Event("focus"));
    doc.dispatchEvent(new Event("visibilitychange"));
    reportActivity();
    expect(seen).not.toHaveBeenCalled();
  });
});
