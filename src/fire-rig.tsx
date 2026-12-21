import { useEffect, useRef, useState } from "react";
import { hit } from "./counter";

// Row eight: Fire Exit. Dag 07 follow-up A was a note about code shape — `forsok` in the course
// hook is a trigger rather than a value, declared, depended on, written, and read by nothing.
// That shape is rebuilt here rather than imported, so this repo holds no course code and the
// counts are taken from a structure the compiler can be run against.
//
// The question is the one the course comment cannot answer: *how many times is it used?* Three
// separate numbers hide inside that. How often the function runs when pressed. How often the
// effect it feeds re-runs. And how often the function itself is re-created, which is what decides
// whether the component below re-renders anything downstream at all.
//
// `forsok` is never read — not in the returned tree, not in the effect body. The dependency array
// is its only reader, which is the row-six finding arriving as a component instead of a cell. If
// the compiled build dropped the state because nothing looks at it, the button stops working, and
// that is worth measuring more than another identity table.

export type FireLog = (entry: { first: boolean; same: boolean }) => void;

export function FireExitProbe({ log }: { log: FireLog }) {
  hit("fire-probe");

  const [forsok, setForsok] = useState(0);
  const [status, setStatus] = useState("laddar");

  function fireExit() {
    hit("fire-call");
    setStatus("laddar");
    setForsok((f) => f + 1);
  }

  // Work started in setup, cancelled in cleanup, settled later. No mention of `forsok` anywhere
  // in here, so the dep list below is the only place that value appears outside its own setter.
  useEffect(() => {
    hit("fire-effect");
    let live = true;
    Promise.resolve().then(() => {
      if (live) {
        hit("fire-settle");
        setStatus("klar");
      }
    });
    return () => {
      live = false;
      hit("fire-cleanup");
    };
  }, [forsok]);

  // Identity is polled from an effect with no dependency list, not from the body: row seven
  // showed a render-phase call can be skipped whole, which would report an unchanging function
  // as an unused one. This effect runs after every committed render in either build.
  const last = useRef<(() => void) | null>(null);
  useEffect(() => {
    log({ first: last.current === null, same: last.current === fireExit });
    last.current = fireExit;
  });

  return (
    <div>
      <button type="button" onClick={fireExit}>
        fire
      </button>
      <p>{`fire-status=${status}`}</p>
    </div>
  );
}
