import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { read, reset } from "./counter";
import { AbortProbe, type GuardMode } from "./abort-rig";

// Row nine: does the `AbortError` guard do anything, and can a test see it without StrictMode?
// `shown` is the status as each committed render reported it, taken from an effect. `keys` is the
// counter map for the phase: [probe, effect, cleanup, start, ok, catch, return, fel, klar].

const KEYS = [
  "abort-probe",
  "abort-effect",
  "abort-cleanup",
  "abort-start",
  "abort-ok",
  "abort-catch",
  "abort-return",
  "abort-shown-fel",
  "abort-shown-klar",
] as const;
const runs = (counts: Record<string, number>) => KEYS.map((k) => counts[k] ?? 0);

async function settle() {
  await waitFor(() => expect(screen.getByText("abort-status=klar")).toBeTruthy());
}

async function run(mode: GuardMode, strict: boolean) {
  // Unmounting the previous tree runs its cleanup, which hits `abort-cleanup`. Clearing the counters
  // at the start of a phase rather than the end keeps that leak out of the numbers below.
  cleanup();
  reset();
  const shown: string[] = [];
  const show = (s: string) => shown.push(s);
  const ui = <AbortProbe mode={mode} show={show} />;
  render(strict ? <StrictMode>{ui}</StrictMode> : ui);
  await settle();
  // The reporting effect is the last thing to touch the counter, so waiting on the DOM alone can
  // read one phase before its own tally lands. It failed once that way across four runs.
  await waitFor(() => expect(shown.at(-1)).toBe("klar"));
  const out = { runs: runs(read()), shown };
  console.log(JSON.stringify({ compiled: __COMPILED_BUILD__, mode, strict, ...out }, null, 1));
  return out;
}

describe("the abort guard", () => {
  beforeEach(() => {
    cleanup();
    reset();
  });

  it("finds nothing to guard on an ordinary mount, in either mode", async () => {
    const guarded = await run("guarded", false);
    const unguarded = await run("unguarded", false);

    // Measured, and the two builds agree on every digit of it: [probe, effect, cleanup, start, ok,
    // catch, return, fel, klar]. No memoization touches this path — the work is a promise the build
    // cannot see, and the state writes happen in its callbacks.
    expect(guarded.runs).toEqual([2, 1, 0, 1, 1, 0, 0, 0, 1]);
    expect(unguarded.runs).toEqual([2, 1, 0, 1, 1, 0, 0, 0, 1]);
    expect(guarded.shown).toEqual(["laddar", "klar"]);
    expect(unguarded.shown).toEqual(["laddar", "klar"]);
  });

  it("shows the guard taken, and the error state it prevents, once StrictMode is in the tree", async () => {
    const guarded = await run("guarded", true);
    const unguarded = await run("unguarded", true);

    // The mount that cleans up mid-flight is what puts a rejection in front of the catch. Guarded:
    // the early return is taken and no error status is ever shown. Unguarded: the rejection lands,
    // and the error screen appears before the retry resolves — the flash, counted instead of assumed.
    // Identical in both builds, one extra render and one extra shown status in the difference.
    expect(guarded.runs).toEqual([4, 2, 1, 2, 1, 1, 1, 0, 1]);
    expect(unguarded.runs).toEqual([6, 2, 1, 2, 1, 1, 0, 1, 1]);
    expect(guarded.shown).toEqual(["laddar", "laddar", "klar"]);
    expect(unguarded.shown).toEqual(["laddar", "laddar", "fel", "klar"]);
    expect(guarded.runs[5]).toBe(1);
    expect(unguarded.runs[5]).toBe(1);
    expect(guarded.runs[6]).toBe(1);
    expect(unguarded.runs[6]).toBe(0);
    expect(screen.getByText("abort-status=klar")).toBeTruthy();
  });

  it("still finds nothing on a retry click, which is what the existing test does", async () => {
    const shown: string[] = [];
    const show = (s: string) => shown.push(s);
    render(<AbortProbe mode="guarded" show={show} />);
    await settle();
    reset();
    shown.length = 0;

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "retry" }));
    await settle();

    const afterRetry = { runs: runs(read()), shown };
    console.log(JSON.stringify({ compiled: __COMPILED_BUILD__, phase: "retry after settle", ...afterRetry }, null, 1));

    // A cleanup did run — the previous effect's — but its request had already settled, so nothing
    // rejected and the guard stayed untaken. The same request is cancelled by the retry path and by
    // StrictMode, and only one of them is cancelled in time to matter.
    expect(afterRetry.runs[2]).toBeGreaterThan(0);
    expect(afterRetry.runs[5]).toBe(0);
    expect(afterRetry.runs[6]).toBe(0);
  });
});
