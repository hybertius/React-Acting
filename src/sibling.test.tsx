import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { read, reset } from "./counter";
import { SharedProbe, TreeProbe, type SharedReport } from "./sibling-rig";

// Row ten. Each phase moves exactly one of the two inputs, with the counters cleared between
// phases, so a number is "runs caused by this one input moving" and nothing else.

const pair = (counts: Record<string, number>, keys: [string, string]) => keys.map((k) => counts[k] ?? 0);

// The three inputs the callback can be handed, in the order the phases produce them. Both builds
// show all three pairs, so these are values and not a counting artefact.
const A1 = 501340; // expensive(1)
const A2 = 184356; // expensive(2)

describe("siblings", () => {
  beforeEach(() => {
    cleanup();
    reset();
  });

  it("counts what moves when one callback reads both calculations", () => {
    const keys: [string, string] = ["shared-a", "shared-b"];
    const seen: number[][] = [];
    const report: SharedReport = (a, b) => seen.push([a, b]);

    const { rerender } = render(<SharedProbe alpha={1} beta={1} report={report} />);
    const mount = pair(read(), keys);

    reset();
    rerender(<SharedProbe alpha={2} beta={1} report={report} />);
    const alphaMoved = pair(read(), keys);

    reset();
    rerender(<SharedProbe alpha={2} beta={2} report={report} />);
    const betaMoved = pair(read(), keys);

    console.log(
      JSON.stringify({ compiled: __COMPILED_BUILD__, shape: "one callback reads both", mount, alphaMoved, betaMoved, seen }, null, 1),
    );

    expect(mount).toEqual([1, 1]);

    // Measured, and the two builds agree exactly: 1/1 in both phases. Not because the two
    // calculations share a fate, but because nothing in this component is cached at all — the emit
    // gives `SharedProbe` a single slot, for the constant paragraph, and leaves both calls and the
    // `report` line running every render. A callback reading two values does not by itself earn a
    // guard; row seven's block had one because the returned tree kept a value out of it.
    expect(alphaMoved).toEqual([1, 1]);
    expect(betaMoved).toEqual([1, 1]);

    // Every phase reached the callback, and the value for the input that stayed put is the number
    // that input produces — recomputed fresh, not carried over, and never stale.
    expect(seen).toEqual([
      [A1, A1],
      [A2, A1],
      [A2, A2],
    ]);
  });

  it("counts what moves when the returned tree reads each on its own", () => {
    const keys: [string, string] = ["tree-a", "tree-b"];
    const { rerender } = render(<TreeProbe alpha={1} beta={1} />);
    const mount = pair(read(), keys);
    const bAtMount = screen.getByText(/^tree-b=/).textContent;

    reset();
    rerender(<TreeProbe alpha={2} beta={1} />);
    const alphaMoved = pair(read(), keys);
    const aAfterAlpha = screen.getByText(/^tree-a=/).textContent;
    const bAfterAlpha = screen.getByText(/^tree-b=/).textContent;
    const bUnchangedWhenAlphaMoved = bAfterAlpha === bAtMount;

    reset();
    rerender(<TreeProbe alpha={2} beta={2} />);
    const betaMoved = pair(read(), keys);
    const aUnchangedWhenBetaMoved = screen.getByText(/^tree-a=/).textContent === aAfterAlpha;

    console.log(
      JSON.stringify(
        {
          compiled: __COMPILED_BUILD__,
          shape: "the tree reads each",
          mount,
          alphaMoved,
          betaMoved,
          aTextAfterBoth: screen.getByText(/^tree-a=/).textContent,
          bTextAfterAlpha: bAfterAlpha,
          bUnchangedWhenAlphaMoved,
          aUnchangedWhenBetaMoved,
        },
        null,
        1,
      ),
    );

    expect(mount).toEqual([1, 1]);
    // The two values are keyed on their own inputs here — `$[0] !== alpha` and `$[2] !== beta` —
    // so moving one leaves the other alone. Control re-runs both, having no guard to lose.
    if (!__COMPILED_BUILD__) {
      expect(alphaMoved).toEqual([1, 1]);
      expect(betaMoved).toEqual([1, 1]);
    } else {
      expect(alphaMoved).toEqual([1, 0]);
      expect(betaMoved).toEqual([0, 1]);
    }
    // The zeros are stability and not a frozen screen: the sibling's text held its value while the
    // other input moved, and both moved values reached the tree.
    expect(bUnchangedWhenAlphaMoved).toBe(true);
    expect(aUnchangedWhenBetaMoved).toBe(true);
    expect(aAfterAlpha).toBe(`tree-a=${A2}`);
    expect(bAfterAlpha).toBe(`tree-b=${A1}`);
  });
});
