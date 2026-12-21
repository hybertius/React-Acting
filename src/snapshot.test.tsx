import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { read, reset } from "./counter";
import { HeldProbe, ReconciledProbe, spara, type SnapItem, type SnapLoan } from "./snapshot-rig";

// Row eleven. One saved loan, one live list, and a price that changes between two fetches. The
// counters are read in the phase after the change, so a number means "this calculation ran again when
// the list moved", and every zero has its rendered text beside it.
//
// `loans` is passed two ways because the two kinds of staleness need separating. A fresh array each
// render keeps every loans-keyed region honest, so what shows is *data* staleness — the copy is old.
// A stable array lets a region hold, so what shows is *cache* staleness on top of it.

const DAYS = 3;
const catalog = (): SnapItem[] => [
  { id: 1, namn: "rep", pris: 10 },
  { id: 2, namn: "cykel", pris: 30 },
];

type Build = "snapshot" | "aliased";
type Refetch = "allocates" | "in-place";
type Probe = "held" | "reconciled";
type Identity = "fresh" | "stable";

const texts = (): string[] => [
  String(screen.getByText(/^snap-kort=/).textContent),
  String(screen.getByText(/^snap-held=/).textContent),
];

const tally = (counts: Record<string, number>, probe: Probe) => [
  counts[`probe-${probe}`] ?? 0,
  counts.kort ?? 0,
  counts[probe === "held" ? "held" : "reconciled"] ?? 0,
];

function run(build: Build, refetch: Refetch, probe: Probe, identity: Identity) {
  cleanup();
  reset();

  const first = catalog();
  const raw: SnapLoan = { item: first[0], days: DAYS };
  const saved = build === "snapshot" ? spara(raw) : raw;
  const loans = [saved];
  const Component = probe === "held" ? HeldProbe : ReconciledProbe;

  const { rerender } = render(<Component loans={loans} catalog={first} />);
  const mount = texts();

  reset();
  const next =
    refetch === "allocates"
      ? [{ ...first[0], id: 1, namn: "rep", pris: 20 }, first[1]]
      : (((first[0] as SnapItem).pris = 20), first);
  rerender(<Component loans={identity === "stable" ? loans : [saved]} catalog={next} />);

  const out = {
    compiled: __COMPILED_BUILD__,
    build,
    refetch,
    probe,
    identity,
    mount,
    after: texts(),
    runs: tally(read(), probe),
    sameObject: next === first,
    loanIsCatalog: saved.item === next[0],
  };
  console.log(JSON.stringify(out, null, 1));
  return out;
}

describe("the snapshot nobody reconciles", () => {
  beforeEach(() => {
    cleanup();
    reset();
  });

  it("separates a saved copy from the live list by identity and by value", () => {
    const first = catalog();
    const saved = spara({ item: first[0], days: DAYS });

    expect(saved.item).not.toBe(first[0]);
    expect(saved.item).toEqual(first[0]);
    expect(saved.days).toBe(DAYS);
  });

  it("reads what each shape shows after the price moves", () => {
    const cases = [
      run("snapshot", "allocates", "held", "fresh"),
      run("snapshot", "in-place", "held", "fresh"),
      run("aliased", "allocates", "held", "fresh"),
      run("aliased", "in-place", "held", "fresh"),
      run("snapshot", "allocates", "reconciled", "fresh"),
      run("snapshot", "in-place", "reconciled", "fresh"),
      run("snapshot", "allocates", "held", "stable"),
      run("snapshot", "in-place", "held", "stable"),
      run("snapshot", "allocates", "reconciled", "stable"),
      run("snapshot", "in-place", "reconciled", "stable"),
    ];

    // `[card, total]` as rendered after the move, and `[probe, kort, calc]` for the runs that produced it.
    const control: [string, string, number[]][] = [
      ["20", "30", [1, 1, 1]],
      ["20", "30", [1, 1, 1]],
      ["20", "30", [1, 1, 1]],
      ["20", "60", [1, 1, 1]],
      ["20", "60", [1, 1, 1]],
      ["20", "60", [1, 1, 1]],
      ["20", "30", [1, 1, 1]],
      ["20", "30", [1, 1, 1]],
      ["20", "60", [1, 1, 1]],
      ["20", "60", [1, 1, 1]],
    ];
    const compiled: [string, string, number[]][] = [
      ["20", "30", [1, 1, 1]],
      ["10", "30", [1, 0, 1]],
      ["20", "30", [1, 1, 1]],
      ["10", "60", [1, 0, 1]],
      ["20", "60", [1, 1, 1]],
      ["10", "60", [1, 0, 1]],
      ["20", "30", [1, 1, 0]],
      ["10", "30", [1, 0, 0]],
      ["20", "60", [1, 1, 1]],
      ["10", "30", [1, 0, 0]],
    ];
    const want = __COMPILED_BUILD__ ? compiled : control;

    cases.forEach((c, i) => {
      expect(c.mount).toEqual(["snap-kort=10", "snap-held=30"]);
      expect([c.after[0].split("=")[1], c.after[1].split("=")[1], c.runs]).toEqual(want[i]);
    });

    // Three claims that hold in either build, so the matrix above is not read as an artefact of one.
    for (const c of cases) {
      // A JSON copy is stale whether the refetch allocates or writes in place: it is a second fact,
      // and no memoization decision can reunite it with the first.
      if (c.build === "snapshot" && c.probe === "held") {
        expect(c.after[1]).toBe("snap-held=30");
      }
      // The card is only ever wrong where the build skipped it, and never wrong where control ran.
      if (!__COMPILED_BUILD__ || c.refetch === "allocates") {
        expect(c.after[0]).toBe("snap-kort=20");
      }
    }

    // The cell the row exists for: reading by `id` is the fix, and it still shows the old total when
    // both identities hold. Control runs it and prints 60; the build never calls it and prints 30.
    const fix = cases[9];
    expect(fix.after[1]).toBe(__COMPILED_BUILD__ ? "snap-held=30" : "snap-held=60");
    expect(fix.runs[2]).toBe(__COMPILED_BUILD__ ? 0 : 1);
  });
});
