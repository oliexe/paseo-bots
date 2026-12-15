import { useEffect, useRef, useState } from "react";

const STEP_MS = 32;
/** Each step reveals this fraction of the text still hidden, and at least one character. */
const CATCH_UP = 8;

/**
 * Paces streamed text the way Paseo's assistant rows do: while a message streams, its text
 * comes into view a few characters per step, faster the further it lags behind, and a complete
 * message shows at once. The SDK's own useRevealedText is deprecated in favour of StreamedText,
 * which draws plain text; the rows here render the paced text as Markdown, so the pacing lives here.
 */
export function useRevealedText(text: string, phase: "streaming" | "complete"): string {
  const [shown, setShown] = useState(() => (phase === "complete" ? text.length : 0));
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
      }, STEP_MS);
    }
  }, [text.length, phase]);

  useEffect(() => () => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  return phase === "complete" ? text : text.slice(0, Math.min(shown, text.length));
}
