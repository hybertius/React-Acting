import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, within, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { read, reset } from "./counter";
import { Rig } from "./fixture";

// Twelfth column: the same fixture, built twice. `npm test` is the control,
// `npm run test:compiler` adds babel-plugin-react-compiler. StrictMode is off,
// so the counts describe React's own behaviour rather than the doubled one.
//
// Three parent re-renders, so a group that skips reads as 0 and a group that
// renders every time reads as 3. Anything in between would be a partial skip.

const KEYS = [
  "a1-alpha",
  "a1-beta",
  "a1-gamma",
  "a2-alpha",
  "a2-beta",
  "a2-gamma",
  "b1-alpha",
  "b1-beta",
  "b1-gamma",
  "b2-alpha",
  "b2-beta",
  "b2-gamma",
  "c-dynamic",
  "d1-live",
  "d2-live",
  "parent",
];

function groupCounts(after: Record<string, number>, prefix: string): number[] {
  // A skipped child never registers, so absence is the zero. Listing the
  // observed keys would make the interesting rows disappear instead of read 0.
  return KEYS.filter((k) => k.startsWith(prefix))
    .sort()
    .map((k) => after[k] ?? 0);
}

describe("compiler on/off against one fixture", () => {
  beforeEach(() => {
    cleanup();
    reset();
  });

  it("counts child bodies for three unrelated parent renders", async () => {
    const user = userEvent.setup();
    render(<Rig />);

    const mount = read();
    expect(mount).toEqual(Object.fromEntries(KEYS.map((k) => [k, 1])));

    reset();
    const bump = screen.getByRole("button", { name: "bump" });
    for (let i = 0; i < 3; i++) await user.click(bump);
    const after = read();

    console.log(
      JSON.stringify(
        {
          compiled: __COMPILED_BUILD__,
          groups: {
            A1: groupCounts(after, "a1-"),
            A2: groupCounts(after, "a2-"),
            B1: groupCounts(after, "b1-"),
            B2: groupCounts(after, "b2-"),
            C: [after["c-dynamic"] ?? 0],
            D: [after["d1-live"] ?? 0, after["d2-live"] ?? 0],
            parent: after["parent"] ?? 0,
          },
        },
        null,
        1,
      ),
    );

    // Load-bearing: if the click never reached the parent, every zero below is
    // meaningless.
    expect(after["parent"]).toBe(3);
    expect(screen.getByText("bump=3")).toBeTruthy();

    // C receives a prop that changed, so it must re-render in both builds.
    expect(after["c-dynamic"]).toBe(3);
    expect(screen.getByText("c-3")).toBeTruthy();

    if (!__COMPILED_BUILD__) {
      // The control, recorded from this run: no memo means no skip, and a
      // memo'd child handed a fresh arrow also gets no skip.
      expect(groupCounts(after, "a1-")).toEqual([3, 3, 3]);
      expect(groupCounts(after, "a2-")).toEqual([3, 3, 3]);
      expect(groupCounts(after, "b1-")).toEqual([0, 0, 0]);
      expect(groupCounts(after, "b2-")).toEqual([3, 3, 3]);
      expect([after["d1-live"], after["d2-live"]]).toEqual([3, 3]);
    } else {
      // Recorded on 2026-12-21 from the compiler build — observed behaviour, not
      // a specification. Every group whose props ignore `bump` drops to zero,
      // memo'd or not, arrow or not. The two groups that read `bump` stay at 3.
      expect(groupCounts(after, "a1-")).toEqual([0, 0, 0]);
      expect(groupCounts(after, "a2-")).toEqual([0, 0, 0]);
      expect(groupCounts(after, "b1-")).toEqual([0, 0, 0]);
      expect(groupCounts(after, "b2-")).toEqual([0, 0, 0]);
      expect([after["d1-live"], after["d2-live"]]).toEqual([3, 3]);
    }

    // The handlers still work after the skips, and still point at their own
    // item. A zero bought with a stale closure fails here.
    await user.click(within(screen.getByTestId("B2")).getAllByRole("button")[1]);
    expect(screen.getByText("picked:b2-beta")).toBeTruthy();

    await user.click(within(screen.getByTestId("A1")).getAllByRole("button")[2]);
    expect(screen.getByText("picked:a1-gamma")).toBeTruthy();

    // D1's handler closes over `bump`, three renders ago. Frozen at mount it
    // would report d1@0, so this line is what separates a correct cache from a
    // cache that simply stopped updating the screen.
    await user.click(within(screen.getByTestId("D1")).getByRole("button"));
    expect(screen.getByText("picked:d1@3")).toBeTruthy();
  });
});
