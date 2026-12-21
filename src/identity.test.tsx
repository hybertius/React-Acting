import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { read, reset } from "./counter";
import { IdentityProbe, ShapeProbe, EffectProbe, type Report, type ShapeReport, type EffectCell } from "./identity-rig";

// Which of the things named `dispatch` keeps one identity across renders where
// nothing it points at has changed. Measured in both builds: the twelfth column
// claimed a hand-written closure ends up pinned, and read that off the emitted
// code. This compares the identities instead.

type Pass = { send: unknown; setNote: unknown; closure: unknown; pinned: unknown; literal: unknown };

function compared(passes: Pass[]) {
  const first = passes[0];
  // Every later render is compared against the mount, which is what "stable
  // identity" claims across a component's lifetime.
  return passes.slice(1).map((pass, i) => ({
    render: i + 2,
    reducerSame: Object.is(first.send, pass.send),
    stateSame: Object.is(first.setNote, pass.setNote),
    closureSame: Object.is(first.closure, pass.closure),
    pinnedSame: Object.is(first.pinned, pass.pinned),
    literalSame: Object.is(first.literal, pass.literal),
  }));
}

type ShapePass = {
  bareJsx: unknown;
  wrappedJsx: unknown;
  bareEscape: unknown;
  wrappedEscape: unknown;
};

type FireEvent = { cell: EffectCell; dep: unknown };

const CELLS: EffectCell[] = [
  "dep-wrapped",
  "dep-bare",
  "dep-memo",
  "dep-both",
  "dep-changes",
  "dep-equal",
];

function effectRows(phases: FireEvent[][]) {
  const depOf = (phase: FireEvent[], cell: EffectCell) =>
    phase.find((event) => event.cell === cell)?.dep;
  return CELLS.map((cell) => {
    const mount = depOf(phases[0], cell);
    const later = phases.slice(1);
    return {
      cell,
      firedAtMount: phases[0].some((event) => event.cell === cell),
      firesAfterMount: later.filter((phase) => phase.some((event) => event.cell === cell)).length,
      // `null` where the effect did not re-run: a dep array is only observable from
      // inside the effect, so a cell that held still has no value to compare against.
      // The fire count is the stability read, and React compares the same way.
      depSame: later.map((phase) => {
        const dep = depOf(phase, cell);
        return dep === undefined ? null : Object.is(mount, dep);
      }),
    };
  });
}

function shapeRows(passes: ShapePass[]) {
  const first = passes[0];
  return passes.slice(1).map((pass, i) => ({
    render: i + 2,
    bareJsxSame: Object.is(first.bareJsx, pass.bareJsx),
    wrappedJsxSame: Object.is(first.wrappedJsx, pass.wrappedJsx),
    bareEscapeSame: Object.is(first.bareEscape, pass.bareEscape),
    wrappedEscapeSame: Object.is(first.wrappedEscape, pass.wrappedEscape),
  }));
}

describe("dispatch identity", () => {
  beforeEach(() => {
    cleanup();
    reset();
  });

  it("compares hook and closure identities against the mount render", async () => {
    const passes: Pass[] = [];
    const report: Report = (send, setNote, closure, pinned, literal) => {
      passes.push({ send, setNote, closure, pinned, literal });
    };

    const user = userEvent.setup();
    render(<IdentityProbe report={report} />);

    expect(read()["identity-probe"]).toBe(1);
    expect(passes.length).toBe(1);

    reset();
    const bump = screen.getByRole("button", { name: "bump" });
    await user.click(bump);
    await user.click(bump);

    const rows = compared(passes);
    console.log(
      JSON.stringify(
        { compiled: __COMPILED_BUILD__, bodies: read()["identity-probe"] ?? 0, passes: passes.length, rows },
        null,
        1,
      ),
    );

    // Load-bearing: three passes means three real body executions — the counter is
    // reset after the mount, so it covers the two clicks — and a `true` row cannot
    // mean the component simply never ran again.
    expect(passes.length).toBe(3);
    expect(read()["identity-probe"]).toBe(2);
    expect(screen.getByText("note=2")).toBeTruthy();

    // The two functions React returned are the documented stable pair, in both
    // builds. `promise 1` in the PARKED table is about these, not about a closure.
    for (const row of rows) {
      expect(row.reducerSame).toBe(true);
      expect(row.stateSame).toBe(true);
    }

    // A `useCallback` closure is stable in the control build, which is the whole
    // point of the wrap — and it is the row probe 5's folk fix rests on. The
    // compiled build is not, and that is recorded below rather than asserted here.
    if (!__COMPILED_BUILD__) {
      for (const row of rows) {
        expect(row.pinnedSame).toBe(true);
      }
    }

    if (!__COMPILED_BUILD__) {
      // Recorded 2026-12-21 from the control build. Promise 1 holds for the two
      // functions React returned and does not transfer to the hand-written closure.
      expect(rows.map((r) => r.closureSame)).toEqual([false, false]);
      expect(rows.map((r) => r.literalSame)).toEqual([false, false]);
    } else {
      // Recorded 2026-12-21 from the compiler build. The emitted body is:
      //
      //   sentinel:  const dispatch = t1;                 // pinned, stable
      //   plain:     const pinned = action_0 => send(...); // useCallback erased
      //   plain:     const literal = { count, dispatch };
      //
      // So the bare arrow was lifted into a run-once cache and the hand-written
      // `useCallback` was *removed* and left to allocate every render. A memoisation
      // the source asked for is not carried into the build; the compiler caches the
      // JSX around it instead. `literalSame` stays false because the object escapes
      // into `report`, and `src/context-rig.tsx` is the case that shows the same
      // literal cached when it goes into JSX instead.
      expect(rows.map((r) => r.closureSame)).toEqual([true, true]);
      expect(rows.map((r) => r.pinnedSame)).toEqual([false, false]);
      expect(rows.map((r) => r.literalSame)).toEqual([false, false]);
    }

    // The guard that makes a pinned closure worth reading as stable rather than as
    // frozen: the closure that stayed the same still reaches the reducer, and the
    // screen shows the new count.
    await user.click(screen.getByRole("button", { name: "tick" }));
    expect(screen.getByText("count=1")).toBeTruthy();
  });

  it("separates the wrap from the use-site across the full two by two", async () => {
    const passes: ShapePass[] = [];
    const report: ShapeReport = (bareJsx, wrappedJsx, bareEscape, wrappedEscape) => {
      passes.push({ bareJsx, wrappedJsx, bareEscape, wrappedEscape });
    };

    const user = userEvent.setup();
    render(<ShapeProbe report={report} />);

    expect(read()["shape-probe"]).toBe(1);
    expect(passes.length).toBe(1);

    reset();
    const bump = screen.getByRole("button", { name: "shape-bump" });
    await user.click(bump);
    await user.click(bump);

    const rows = shapeRows(passes);
    console.log(
      JSON.stringify({ compiled: __COMPILED_BUILD__, bodies: read()["shape-probe"] ?? 0, rows }, null, 1),
    );

    expect(passes.length).toBe(3);
    expect(read()["shape-probe"]).toBe(2);
    expect(screen.getByText("shape-note=2")).toBeTruthy();

    if (!__COMPILED_BUILD__) {
      // Control: the hook does its documented job at both use-sites, and a bare
      // arrow is new at both. Use-site changes nothing without a compiler.
      expect(rows.map((r) => r.bareJsxSame)).toEqual([false, false]);
      expect(rows.map((r) => r.wrappedJsxSame)).toEqual([true, true]);
      expect(rows.map((r) => r.bareEscapeSame)).toEqual([false, false]);
      expect(rows.map((r) => r.wrappedEscapeSame)).toEqual([true, true]);
    } else {
      // Recorded 2026-12-21 from the compiler build, and it is the inverse of the
      // control. The wrap decides nothing — bare and wrapped match each other at both
      // use-sites. The use-site decides everything: reaching the returned tree pins a
      // value, and reaching only `report` leaves it allocating. So `IdentityProbe`'s
      // `pinned` row went `different` because nothing downstream needed it, not
      // because the compiler declined the hook, and the emitted code says the hook is
      // simply absent at both use-sites: `useCallback` appears nowhere in the compiled
      // output, and the two JSX-reachable arrows land in sentinel slots while the two
      // escaping ones are plain allocations.
      expect(rows.map((r) => r.bareJsxSame)).toEqual([true, true]);
      expect(rows.map((r) => r.wrappedJsxSame)).toEqual([true, true]);
      expect(rows.map((r) => r.bareEscapeSame)).toEqual([false, false]);
      expect(rows.map((r) => r.wrappedEscapeSame)).toEqual([false, false]);
    }

    // Same guard as the first probe, on both JSX-reachable cells: a pinned handler
    // that no longer reaches the reducer would make every `true` above meaningless.
    await user.click(screen.getByRole("button", { name: "use-bare" }));
    expect(screen.getByText("shape-count=1")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "use-wrapped" }));
    expect(screen.getByText("shape-count=2")).toBeTruthy();
  });

  it("counts effect re-fires where a dep array is the only use-site", async () => {
    const phases: FireEvent[][] = [];
    let current: FireEvent[] = [];
    const fire = (cell: EffectCell, dep: unknown) => {
      current.push({ cell, dep });
    };

    const user = userEvent.setup();
    render(<EffectProbe fire={fire} />);
    phases.push(current);
    current = [];

    expect(read()["effect-probe"]).toBe(1);
    expect(phases[0].length).toBe(6);

    reset();
    const bump = screen.getByRole("button", { name: "effect-bump" });
    await user.click(bump);
    phases.push(current);
    current = [];
    await user.click(bump);
    phases.push(current);

    const rows = effectRows(phases);
    // What the dep held, per phase, so a re-fire can be read as *meaningless* rather
    // than merely extra: identical contents at mount and at both later renders is the
    // case React names, and this is the only place the rig can show it.
    const equalContents = phases.map(
      (phase) => (phase.find((event) => event.cell === "dep-equal")?.dep as { count: number } | undefined)?.count ?? null,
    );
    console.log(
      JSON.stringify(
        { compiled: __COMPILED_BUILD__, bodies: read()["effect-probe"] ?? 0, equalContents, rows },
        null,
        1,
      ),
    );

    // Load-bearing guards. `absence is the zero` cuts both ways here: an effect that
    // never ran would report the same clean counts as an effect whose deps held, so
    // every cell has to have fired at the mount, and the body has to have run twice.
    expect(phases.length).toBe(3);
    expect(read()["effect-probe"]).toBe(2);
    expect(screen.getByText("effect-note=2")).toBeTruthy();
    for (const row of rows) {
      expect(row.firedAtMount).toBe(true);
    }

    if (!__COMPILED_BUILD__) {
      // Control, recorded from the run: the hook holds its dep still and the effect
      // never re-fires, a bare arrow or object re-fires on every render, and a dep that
      // genuinely changes re-fires too. This is why the hooks are documented.
      expect(rows.map((r) => [r.cell, r.firesAfterMount])).toEqual([
        ["dep-wrapped", 0],
        ["dep-bare", 2],
        ["dep-memo", 0],
        ["dep-both", 0],
        ["dep-changes", 2],
        ["dep-equal", 2],
      ]);
      expect(rows.map((r) => r.depSame)).toEqual([
        [null, null],
        [false, false],
        [null, null],
        [null, null],
        [false, false],
        [false, false],
      ]);
      // The line the docs' wording rests on: a new object every render whose contents sat
      // at 0 the whole time, so both extra runs below were the effect firing for nothing.
      // React compares with `Object.is` and cannot see the contents are equal; only the
      // author knows, and `useMemo` is how the author tells it.
      expect(equalContents).toEqual([0, 0, 0]);
    } else {
      // Compiler build, recorded 2026-12-21 from the run. `useCallback` and `useMemo`
      // appear nowhere in the emitted body — yet every cell that held still in the
      // control build still holds, and the cell that must change still changes. The
      // emitted output puts each dep *array* in its own run-once slot:
      //
      //   $[10] === sentinel -> t8  = [wrapped]
      //   $[13] === sentinel -> t10 = [bare]        // no hook in the source, pinned anyway
      //   $[16] === sentinel -> t12 = [memoed]
      //   $[19] === sentinel -> t14 = [both]
      //   $[23] !== shifting -> t16 = [shifting]    // a real dependency check
      //   $[28] !== equal    -> t18 = [equal]
      //
      // So an effect dep array is a use-site the compiler has to honour: re-firing an
      // effect is observable behaviour, not a lost optimisation. That is narrower than
      // "reachability from the cached JSX", which is how `ShapeProbe` was worded — the
      // dep array is a second kind of reachability, and a render-phase callback is not
      // reachability at all. The `dep-changes` row is what keeps the four zeros honest.
      // The row that answers React's wording is `dep-equal`, and the answer is in the
      // emitted allocation site:
      //
      //   if ($[6] !== count) { t6 = { count }; $[6] = count; $[7] = t6 }
      //
      // The object is keyed on `count`, not on the render, so while `note` moves the
      // literal never rebuilds and its dep array (`$[28] !== equal`) never changes. The
      // build writes the `useMemo(() => ({ count }), [count])` that an author would have
      // had to declare by hand — the exact case the escape-hatch paragraph names, with
      // nothing left there for the hatch to fix.
      expect(rows.map((r) => [r.cell, r.firesAfterMount])).toEqual([
        ["dep-wrapped", 0],
        ["dep-bare", 0],
        ["dep-memo", 0],
        ["dep-both", 0],
        ["dep-changes", 2],
        ["dep-equal", 0],
      ]);
      expect(rows.map((r) => r.depSame)).toEqual([
        [null, null],
        [null, null],
        [null, null],
        [null, null],
        [false, false],
        [null, null],
      ]);
    }

    // The pinned dep is not a frozen one: the same `both` value the effect holds still
    // dispatches, and the screen shows the new count.
    await user.click(screen.getByRole("button", { name: "effect-tick" }));
    expect(screen.getByText("effect-count=1")).toBeTruthy();
  });
});
