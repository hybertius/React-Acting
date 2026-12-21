import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { read, reset } from "./counter";
import { CostProbe, type CostReport } from "./cost-rig";

// Does the build cache the *work*, or only the things something downstream needs? The
// rig computes the same expression three ways from the same held-still input: bare and
// escaping into the report callback, wrapped in `useMemo`, and bare in a position the
// returned tree reads.
//
// Counts are taken inside the calculation, so a number is a run of the loop. Each phase
// starts with `reset()`, so every array below is runs *within that phase only*.
//
// The `seen` rows cannot be the measurement here. Read from the emitted code, the
// compiler moved `report(bareEscape, hookEscape, bareJsx)` inside the same guarded block
// as the calculations, keyed on `$[0] !== report || $[1] !== seed`, so a render where the
// callback and the seed both hold still does not *call* `report` at all. Control calls it
// every render. `hit()` inside `expensive` is the channel that survives both builds; the
// rows are kept to show the result reaching the parent unchanged.

const KEYS = ["cost-bare-escape", "cost-hook-escape", "cost-bare-jsx"] as const;
const extra = (counts: Record<string, number>) => KEYS.map((k) => counts[k] ?? 0);

describe("cost of a calculation", () => {
  beforeEach(() => {
    cleanup();
    reset();
  });

  it("counts runs of an expensive calculation across renders where its input held", async () => {
    const seen: number[][] = [];
    const report: CostReport = (bareEscape, hookEscape, bareJsx) => {
      seen.push([bareEscape, hookEscape, bareJsx]);
    };

    const user = userEvent.setup();
    const { rerender } = render(<CostProbe seed={7} report={report} />);
    const mount = extra(read());

    reset();
    const bump = screen.getByRole("button", { name: "cost-bump" });
    await user.click(bump);
    await user.click(bump);

    const counts = read();
    console.log(
      JSON.stringify(
        { compiled: __COMPILED_BUILD__, bodies: counts["cost-probe"], mount, runs: extra(counts), reportCalls: seen.length },
        null,
        1,
      ),
    );

    // Guards that the component really did render, so a zero below cannot be a frozen
    // screen: two extra bodies, the note on screen, and the mount render having run the
    // work once in each cell.
    expect(counts["cost-probe"]).toBe(2);
    expect(screen.getByText("cost-note=2")).toBeTruthy();
    expect(mount).toEqual([1, 1, 1]);
    // Every render so far produced the identical result, so a cell that ran zero extra
    // times skipped work that could have been skipped, and one that ran twice did it for
    // nothing.
    expect(seen.every((row) => row.join("|") === seen[0].join("|"))).toBe(true);

    if (!__COMPILED_BUILD__) {
      // Control: nothing but the hook is cached, and the hook is the only cell whose
      // re-run the build cannot be talked out of.
      expect(seen.length).toBe(3);
      expect(extra(counts)).toEqual([2, 0, 2]);
    } else {
      // Compiled: the two bare cells ran zero extra times, and `report` was not called on
      // either of those renders. Absence is the zero in two directions — the counter key
      // is missing and the parent heard nothing.
      expect(seen.length).toBe(1);
      expect(extra(counts)).toEqual([0, 0, 0]);
    }

    // The phase the emitted output asked for. One region holds the calculations *and* the
    // `report` call, keyed on both `report` and `seed`, so an unstable prop function
    // governs cache for work that never reads it. The seed stays exactly where it was and
    // only the callback moves: a run of a bare cell here has no input of its own behind
    // it. The hook cell is the one that does not follow the callback, because its slot is
    // keyed on `seed` alone.
    reset();
    const callsBefore = seen.length;
    rerender(<CostProbe seed={7} report={(a, b, c) => seen.push([a, b, c])} />);
    rerender(<CostProbe seed={7} report={(a, b, c) => seen.push([a, b, c])} />);
    const afterReportChange = read();
    console.log(
      JSON.stringify(
        { phase: "report churns, seed held", compiled: __COMPILED_BUILD__, runs: extra(afterReportChange), reportCalls: seen.length - callsBefore },
        null,
        1,
      ),
    );

    // Measured in both builds: [bare-escape, hook-escape, bare-jsx] = 2/0/2 for two
    // renders whose only change is the callback. Control gets there by never caching; the
    // compiled build gets there by caching everything in the region *including* against
    // `report`, so the movement it keyed on belongs to neither bare cell. The hook cell is
    // 0 in both, and in the compiled build that 0 comes from a slot keyed on `seed` alone.
    expect(extra(afterReportChange)).toEqual([2, 0, 2]);

    // The staleness guard for a cost claim: change the input and the work has to happen
    // again, with the new result reaching the screen. Otherwise a zero above could be a
    // value nobody ever recomputed.
    const before = seen[0][2];
    reset();
    rerender(<CostProbe seed={8} report={report} />);
    const afterSeedChange = read();
    const seed8 = seen[seen.length - 1][2];
    console.log(
      JSON.stringify(
        { phase: "seed changes", compiled: __COMPILED_BUILD__, before, after: seen.at(-1), runs: extra(afterSeedChange), reportCalls: seen.length },
        null,
        1,
      ),
    );
    expect(extra(afterSeedChange)).toEqual([1, 1, 1]);
    expect(seed8).not.toBe(before);
    expect(screen.getByText(`cost-jsx=${seed8}`)).toBeTruthy();
  });
});
