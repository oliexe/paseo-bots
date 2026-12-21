import { useEffect, useRef, useState } from "react";

const STEP_MS = 32;
/** Each step reveals this fraction of the text still hidden, and at least one character. */
const CATCH_UP = 8;

/** Splits streamed Markdown into completed top-level paragraphs and the one still streaming. */
export function splitStreamingMarkdown(text: string): { stable: string; active: string } {
  let fence: { char: string; length: number } | null = null;
  let boundary = 0;
  let offset = 0;
  while (offset < text.length) {
    const newline = text.indexOf("\n", offset);
    const lineEnd = newline === -1 ? text.length : newline;
    const line = text.slice(offset, lineEnd);
    const trimmed = line.trimStart();
    if (fence) {
      const close = /^(`{3,}|~{3,})\s*$/.exec(trimmed);
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length) fence = null;
    } else {
      const open = /^(`{3,}|~{3,})/.exec(trimmed);
      if (open) fence = { char: open[1]![0]!, length: open[1]!.length };
      else if (newline !== -1 && line.trim() === "") boundary = newline + 1;
    }
    if (newline === -1) break;
    offset = newline + 1;
  }
  return boundary > 0 ? { stable: text.slice(0, boundary), active: text.slice(boundary) } : { stable: "", active: text };
}

/**
 * Paces streamed text the way Paseo's assistant rows do: while a message streams, its text
 * comes into view a few characters per step, faster the further it lags behind, and a complete
 * message shows at once. The SDK's own useRevealedText is deprecated in favour of StreamedText,
 * which draws plain text; the rows here render the paced text as Markdown, so the pacing lives here.
 */
export function useRevealedText(text: string, phase: "streaming" | "complete", stepMs = STEP_MS): string {
  // Start from the text already received so mounting mid-stream (or remounting
  // after a row split) never replays completed prefixes from character 0.
  const [shown, setShown] = useState(() => text.length);
  const shownRef = useRef(shown);
  const targetRef = useRef(text.length);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  targetRef.current = text.length;

  useEffect(() => {
    const stop = () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
    if (phase === "complete") {
      stop();
      shownRef.current = text.length;
      setShown(text.length);
      return;
    }
    // A message that was replaced by a shorter one shows what still fits.
    if (shownRef.current > text.length) {
      shownRef.current = text.length;
      setShown(text.length);
    }
    if (shownRef.current >= text.length) {
      stop();
      return;
    }
    if (timerRef.current === null) {
      timerRef.current = setInterval(() => {
        const target = targetRef.current;
        const remaining = target - shownRef.current;
        if (remaining <= 0) {
          stop();
          return;
        }
        shownRef.current = Math.min(target, shownRef.current + Math.max(1, Math.ceil(remaining / CATCH_UP)));
        setShown(shownRef.current);
        if (shownRef.current >= targetRef.current) stop();
      }, stepMs);
    }
  }, [text.length, phase, stepMs]);

  useEffect(() => () => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  return phase === "complete" ? text : text.slice(0, Math.min(shown, text.length));
}
