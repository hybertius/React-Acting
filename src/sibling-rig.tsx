import { hit } from "./counter";

// Row ten: siblings. Row seven's emit left one region holding three calculations whose inputs
// were all the same value, so it could not say whether the build caches a calculation *for its
// own input* or for whatever else shares the block. This rig separates the two inputs — `alpha`
// and `beta` — and gives them two different consumer shapes:
//
//   SharedProbe — both results flow into one callback. One reader, two values.
//   TreeProbe   — each result is read by the returned tree on its own. Two readers.
//
// The claim being tested is the one the parent answer made: neither sibling is the parent, the
// consumer is, so the shared shape should re-run both when either input moves and the tree shape
// should re-run only the one that moved. If the tree shape also re-runs both, the region is not
// named after its consumer and rows seven and eight need re-reading.
//
// Counting stays inside `expensive`, never in the callback — row seven showed a render-phase call
// can be skipped whole, and here the call being skipped would be the very evidence.
//
// Measured outcome, and the premise was only half right. The tree shape does split: 1/0 when alpha
// moves, 0/1 when beta moves, keyed on `$[0] !== alpha` and `$[2] !== beta`. The shared shape runs
// both every time — but not because they share a region. The emit gives `SharedProbe` one slot,
// for the constant paragraph, and leaves both calls and the `report` line outside any guard. A
// callback reading two values is not by itself a reason to keep either one. Row seven's three
// cells shared a guard because the returned tree kept a value out of that block; the guard is
// there for the keeper, and the rest of the block rides along.

function expensive(seed: number, key: string): number {
  hit(key);
  let n = seed + 11;
  for (let i = 0; i < 2048; i++) {
    n = (n * 31 + i) % 1000003;
  }
  return n;
}

export type SharedReport = (a: number, b: number) => void;

export function SharedProbe({ alpha, beta, report }: { alpha: number; beta: number; report: SharedReport }) {
  hit("shared-probe");
  const a = expensive(alpha, "shared-a");
  const b = expensive(beta, "shared-b");
  report(a, b);
  return <p>{"shared-rendered"}</p>;
}

export function TreeProbe({ alpha, beta }: { alpha: number; beta: number }) {
  hit("tree-probe");
  const a = expensive(alpha, "tree-a");
  const b = expensive(beta, "tree-b");
  return (
    <div>
      <p>{`tree-a=${a}`}</p>
      <p>{`tree-b=${b}`}</p>
    </div>
  );
}
