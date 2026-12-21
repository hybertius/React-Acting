import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, type ReactNode } from "react";
import { read, reset } from "./counter";
import { FireExitProbe, type FireLog } from "./fire-rig";

// Row eight: Fire Exit — the rebuilt trigger from dag 07 follow-up A, counted instead of
// described. `runs` is [probe, call, effect, cleanup, settle] for the keys hit inside each of
// those, and `identity` is one entry per committed render: "first" for the mount, then "same"
// when the function the effect saw was the object it saw last time, "new" when it was not.
//
// Three tests, because the mount form turned out to be a variable and not a detail: no
// StrictMode, StrictMode handed to Testing Library's `wrapper` option, and StrictMode written as
// the element tree the way an app entry point does it. The first is the row, the last two are
// why an earlier reading of the course hook said the abort never happens.

const KEYS = ["fire-probe", "fire-call", "fire-effect", "fire-cleanup", "fire-settle"] as const;
const runs = (counts: Record<string, number>) => KEYS.map((k) => counts[k] ?? 0);
const tags = (seen: { first: boolean; same: boolean }[]) =>
  seen.map((s) => (s.first ? "first" : s.same ? "same" : "new"));

async function fireAndSettle(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "fire" }));
  await waitFor(() => expect(screen.getByText("fire-status=klar")).toBeTruthy());
}

describe("fire exit", () => {
  beforeEach(() => {
    cleanup();
    reset();
  });

  it("counts how many times the trigger function is used, without StrictMode", async () => {
    const seen: { first: boolean; same: boolean }[] = [];
    const log: FireLog = (entry) => seen.push(entry);

    const user = userEvent.setup();
    render(<FireExitProbe log={log} />);
    await waitFor(() => expect(screen.getByText("fire-status=klar")).toBeTruthy());
    const mount = { runs: runs(read()), identity: tags(seen) };

    reset();
    seen.length = 0;
    await fireAndSettle(user);
    const firstFire = { runs: runs(read()), identity: tags(seen) };
    reset();
    seen.length = 0;
    await fireAndSettle(user);
    const secondFire = { runs: runs(read()), identity: tags(seen) };

    console.log(
      JSON.stringify({ compiled: __COMPILED_BUILD__, mount, firstFire, secondFire }, null, 1),
    );

    // Structural guards, so a zero below means "not used" and not "the button is dead".
    expect(firstFire.runs[1]).toBeGreaterThan(0);
    expect(firstFire.runs[2]).toBeGreaterThan(0);
    expect(screen.getByText("fire-status=klar")).toBeTruthy();
    // The premise: nothing renders the trigger. The only text the rig produces is the status.
    expect(screen.getAllByRole("paragraph")).toHaveLength(1);
    expect(screen.queryByText(/0|1|2/)).toBeNull();

    // Measured. One press of the trigger is two renders, one call, one effect re-run, one
    // cleanup and one settle in *both* builds — the compiler does not make the fire exit cheaper,
    // and it does not skip it. What differs is how often the function is created: "new" on every
    // render uncompiled, "same" compiled, because `onClick={fireExit}` is a use-site in the tree
    // the component returns. Same use counts, different allocations.
    expect(firstFire.runs).toEqual([2, 1, 1, 1, 1]);
    expect(secondFire.runs).toEqual([2, 1, 1, 1, 1]);
    expect(mount.runs).toEqual([2, 0, 1, 0, 1]);
    if (!__COMPILED_BUILD__) {
      expect(mount.identity).toEqual(["first", "new"]);
      expect(firstFire.identity).toEqual(["new", "new"]);
    } else {
      expect(mount.identity).toEqual(["first", "same"]);
      expect(firstFire.identity).toEqual(["same", "same"]);
    }
  });

  it("counts the same uses when the tree mounts twice, as StrictMode makes it", async () => {
    const seen: { first: boolean; same: boolean }[] = [];
    const log: FireLog = (entry) => seen.push(entry);
    const wrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;

    const user = userEvent.setup();
    render(<FireExitProbe log={log} />, { wrapper });
    await waitFor(() => expect(screen.getByText("fire-status=klar")).toBeTruthy());
    const mount = { runs: runs(read()), identity: tags(seen) };

    reset();
    seen.length = 0;
    await fireAndSettle(user);
    const firstFire = { runs: runs(read()), identity: tags(seen) };

    console.log(JSON.stringify({ compiled: __COMPILED_BUILD__, strictMode: { mount, firstFire } }, null, 1));

    // Measured, and identical in the two builds: with StrictMode handed to Testing Library's
    // `wrapper` option, the mount produces four bodies but the trigger effect runs *once* and is
    // never cleaned up. This is the form that made the same hook look un-aborted in the dag repo.
    expect(mount.runs).toEqual([4, 0, 1, 0, 1]);
    expect(firstFire.runs).toEqual([4, 1, 1, 1, 1]);
  });

  // The same tree with StrictMode written inline instead of handed to RTL's `wrapper` option.
  // Two earlier readings of "StrictMode mounts twice" disagreed with each other, and the only
  // thing that differed between them was which of these two forms was used, so the form is the
  // variable being measured here rather than an implementation detail of the rig.
  it("counts them again with StrictMode as the element tree rather than an option", async () => {
    const seen: { first: boolean; same: boolean }[] = [];
    const log: FireLog = (entry) => seen.push(entry);

    const user = userEvent.setup();
    render(
      <StrictMode>
        <FireExitProbe log={log} />
      </StrictMode>,
    );
    await waitFor(() => expect(screen.getByText("fire-status=klar")).toBeTruthy());
    const mount = { runs: runs(read()), identity: tags(seen) };

    reset();
    seen.length = 0;
    await fireAndSettle(user);
    const firstFire = { runs: runs(read()), identity: tags(seen) };

    console.log(JSON.stringify({ compiled: __COMPILED_BUILD__, inlineStrict: { mount, firstFire } }, null, 1));

    // Measured, and identical in the two builds. With StrictMode as the element tree — the form
    // `src/main.tsx` uses in the course app — the mount runs the trigger effect **twice** and
    // cleans up **once**, where the `wrapper` option above ran it once and never cleaned up. Same
    // four bodies either way, so the render half of StrictMode was on in both; only the effect
    // half moved. That is the difference between the two readings of the same hook, and it is a
    // property of how the tree was mounted, not of the build.
    expect(mount.runs).toEqual([4, 0, 2, 1, 1]);
    expect(firstFire.runs).toEqual([4, 1, 1, 1, 1]);
    // The extra setup re-runs with the closure it already committed, so StrictMode's second pass
    // sees the *same* function. Then the settle render is a fresh one — or not, compiled.
    expect(mount.identity[1]).toBe("same");
    if (!__COMPILED_BUILD__) {
      expect(mount.identity).toEqual(["first", "same", "new"]);
    } else {
      expect(mount.identity).toEqual(["first", "same", "same"]);
    }
  });
});
