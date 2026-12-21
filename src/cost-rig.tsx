import { useMemo, useState } from "react";
import { hit } from "./counter";

// Row seven: cost rather than identity. The six cells in `identity-rig.tsx` count effect
// re-fires, which is a behaviour question. This one asks what the build does with *work* —
// a pure calculation whose result nothing downstream has to see arrive in the same object.
//
// It is the remaining claim in React's escape-hatch paragraph. The compiler page says
// expensive calculations "also get memoized", and the paragraph keeps the hooks available
// for "precise control"; the hooks' own page hedges the same thing from the other side,
// that the compiler "only memoizes React components and hooks, not every function". Which
// way it goes in a component body is measurable, so measure it.
//
// The counting is inside `expensive`, which is a module function rather than a component,
// so the number is a run of the work and not a render. The per-file proof in
// `tools/check-compiler.mjs` cannot see a bail-out by one component in a file another
// component transformed in, so the emitted slots for `CostProbe` are recorded in the test
// comment instead — if that read stops matching, these counts mean nothing.
//
// One shape in this rig is not a control-vs-compiled comparison but a hole in the rig
// itself, and it was found by reading the emit rather than the counts: `report(...)` is
// pulled into the same cached region as the calculations, so in the compiled build the
// parent is not called at all on renders where `seed` and `report` both hold still. A
// render-phase callback can therefore go silent on exactly the renders being measured,
// which is why `hit()` inside `expensive` is the counting channel here.

export type CostReport = (bareEscape: number, hookEscape: number, bareJsx: number) => void;

function expensive(seed: number, key: string): number {
  hit(key);
  let n = seed + 17;
  for (let i = 0; i < 4096; i++) {
    n = (n * 33 + i) % 1000003;
  }
  return n;
}

export function CostProbe({ seed, report }: { seed: number; report: CostReport }) {
  hit("cost-probe");

  // `note` is the unrelated state that forces the re-renders. `seed` is held still through
  // them, which is the whole premise: the inputs did not move.
  const [note, setNote] = useState(0);

  // The three cells, all computing the identical expression from the identical input.
  const bareEscape = expensive(seed, "cost-bare-escape");
  const hookEscape = useMemo(() => expensive(seed, "cost-hook-escape"), [seed]);
  // This one reaches the returned tree, so `ShapeProbe`'s reachability rule predicts it
  // gets a slot. If cost caches where identity did not, the two rules are different rules.
  const bareJsx = expensive(seed, "cost-bare-jsx");

  report(bareEscape, hookEscape, bareJsx);

  return (
    <div>
      <button type="button" onClick={() => setNote((n) => n + 1)}>
        cost-bump
      </button>
      <p>{`cost-note=${note}`}</p>
      <p>{`cost-jsx=${bareJsx}`}</p>
    </div>
  );
}
