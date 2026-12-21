import { useEffect, useState } from "react";
import { hit } from "./counter";

// Row nine: Fire Exit's door, tested from the other side. Dag 07 follow-up B is that the
// `AbortError` guard in `usePrylar.ts` has no test — the existing suite asserts the signal is
// forwarded, never that the early return is taken. This rig is that shape rebuilt (no course code),
// with the guard and its absence as two values of one prop, so "would anything actually break" is
// measured rather than edited into someone's coursework.
//
// The promise below rejects only while it is still pending, which is the whole point: an abort that
// lands after settlement cannot reach the `catch`. So the guard is exercised by a mount that cleans
// up mid-flight — StrictMode inline, in the test — and by nothing else in the ordinary render path.
//
// `mode` sits in the dependency list so switching it re-runs the effect rather than mixing two
// behaviours inside one run. Nothing reads `forsok`; it is row eight's trigger, kept because the
// retry path is a second way for an in-flight request to be cancelled.

export type GuardMode = "guarded" | "unguarded";

function pretendFetch(signal?: AbortSignal): Promise<number> {
  hit("abort-start");
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(1), 8);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    });
  });
}

export function AbortProbe({ mode, show }: { mode: GuardMode; show: (status: string) => void }) {
  hit("abort-probe");

  const [forsok, setForsok] = useState(0);
  const [status, setStatus] = useState("laddar");

  useEffect(() => {
    hit("abort-effect");
    const controller = new AbortController();
    pretendFetch(controller.signal)
      .then(() => {
        hit("abort-ok");
        setStatus("klar");
      })
      .catch((err: unknown) => {
        hit("abort-catch");
        // The line under test. Taken or not, everything after it is the difference between the modes.
        if (mode === "guarded" && err instanceof DOMException && err.name === "AbortError") {
          hit("abort-return");
          return;
        }
        setStatus("fel");
      });
    return () => {
      controller.abort();
      hit("abort-cleanup");
    };
  }, [forsok, mode]);

  // An effect, not a render-phase call: row seven showed a call made from the body can be skipped
  // whole, and a skipped report would read here as a status that never appeared.
  useEffect(() => {
    hit(`abort-shown-${status}`);
    show(status);
  }, [status, show]);

  return (
    <div>
      <button type="button" onClick={() => setForsok((f) => f + 1)}>
        retry
      </button>
      <p>{`abort-status=${status}`}</p>
    </div>
  );
}
