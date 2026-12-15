import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRevealedText } from "../client/chat/stream/reveal";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReactTestRenderer | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  vi.useRealTimers();
});

function mountReveal(initialText: string, initialPhase: "streaming" | "complete") {
  let revealed = "";
  function Harness({ text, phase }: { text: string; phase: "streaming" | "complete" }) {
    revealed = useRevealedText(text, phase);
    return null;
  }
  return {
    mount: async () => {
      await act(async () => {
        root = create(<Harness text={initialText} phase={initialPhase} />);
      });
    },
    update: async (text: string, phase: "streaming" | "complete") => {
      await act(async () => {
        root!.update(<Harness text={text} phase={phase} />);
      });
    },
    value: () => revealed,
  };
}

describe("useRevealedText", () => {
  it("keeps revealing smoothly when streaming updates arrive faster than the 32ms tick", async () => {
    vi.useFakeTimers();
    const harness = mountReveal("Hello", "streaming");
    await harness.mount();
    expect(harness.value()).toBe("");

    // Rapid updates every 15ms must not starve the 32ms reveal interval.
    await act(async () => { await vi.advanceTimersByTimeAsync(15); });
    await harness.update("Hello world", "streaming");
    await act(async () => { await vi.advanceTimersByTimeAsync(15); });
    await harness.update("Hello world from stream", "streaming");
    await act(async () => { await vi.advanceTimersByTimeAsync(15); });

    expect(harness.value().length).toBeGreaterThan(0);

    // Let the interval catch up completely and verify no timer remains active.
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(harness.value()).toBe("Hello world from stream");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clamps immediately when streaming text is replaced by a shorter string", async () => {
    vi.useFakeTimers();
    const harness = mountReveal("A very long message in progress", "streaming");
    await harness.mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(128); });
    expect(harness.value().length).toBeGreaterThan(5);

    await harness.update("Short", "streaming");
    expect(harness.value()).toBe("Short");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shows the full text at once and stops pending timers on completion", async () => {
    vi.useFakeTimers();
    const harness = mountReveal("Streaming text that completes early", "streaming");
    await harness.mount();
    expect(harness.value()).toBe("");
    expect(vi.getTimerCount()).toBe(1);

    await harness.update("Streaming text that completes early!", "complete");
    expect(harness.value()).toBe("Streaming text that completes early!");
    expect(vi.getTimerCount()).toBe(0);
  });
});
