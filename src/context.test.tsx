import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, within, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { read, reset } from "./counter";
import { ContextRig } from "./context-rig";

// The context group, measured in the same two builds as A–D. Three provider
// re-renders with `loans` unchanged; the consumer is `memo`'d and reads only the
// state, so the only thing that can re-render it is the identity of the value
// object. 3 = re-rendered every time, 0 = never again.

const TAGS = ["e1", "e2", "e3"];

function count(after: Record<string, number>, key: string): number {
  // Same rule as the compiler pair: a skipped component never registers, so
  // absence is the zero rather than a missing row.
  return after[key] ?? 0;
}

describe("context provider shapes", () => {
  beforeEach(() => {
    cleanup();
    reset();
  });

  it("counts consumer bodies for three provider renders with the state unchanged", async () => {
    const user = userEvent.setup();
    render(<ContextRig />);

    const mount = read();
    for (const tag of TAGS) {
      expect(count(mount, `${tag}-provider`)).toBe(1);
      expect(count(mount, `${tag}-consumer`)).toBe(1);
    }

    reset();
    const bump = screen.getByRole("button", { name: "bump" });
    for (let i = 0; i < 3; i++) await user.click(bump);
    const after = read();

    console.log(
      JSON.stringify(
        {
          compiled: __COMPILED_BUILD__,
          consumers: TAGS.map((tag) => count(after, `${tag}-consumer`)),
          providers: TAGS.map((tag) => count(after, `${tag}-provider`)),
          parent: count(after, "context-parent"),
        },
        null,
        1,
      ),
    );

    // Load-bearing: the renders happened, so a consumer zero is a skip and not a
    // click that never reached the tree.
    expect(count(after, "context-parent")).toBe(3);
    for (const tag of TAGS) {
      expect(count(after, `${tag}-provider`)).toBe(3);
      expect(screen.getByText(`${tag}-note-3`)).toBeTruthy();
    }

    if (!__COMPILED_BUILD__) {
      // Recorded 2026-12-21 from the control build.
      expect(count(after, "e1-consumer")).toBe(3);
      expect(count(after, "e2-consumer")).toBe(3);
      expect(count(after, "e3-consumer")).toBe(0);
    } else {
      // Recorded 2026-12-21 from the compiler build — observed, not specified. The
      // emitted provider caches the object literal behind a check on `loans` alone,
      // because it also pins the `action => send(action)` closure to a run-once
      // block. A stable object means a stable context value, so the three shapes
      // stop differing: the memo'd consumer is skipped in all of them.
      expect(count(after, "e1-consumer")).toBe(0);
      expect(count(after, "e2-consumer")).toBe(0);
      expect(count(after, "e3-consumer")).toBe(0);
    }

    // The must-have guard: a zero bought by a frozen value is a broken picture.
    // On a render where the state *does* change, every consumer must show it.
    for (const tag of TAGS) {
      await user.click(within(screen.getByTestId(tag)).getByRole("button", { name: `${tag}-extend` }));
      expect(screen.getByText(`${tag}:drill/4,saw/7`)).toBeTruthy();
    }

    reset();
    await user.click(within(screen.getByTestId("e1")).getByRole("button", { name: "e1-extend" }));
    const changed = read();

    // Not just new text — a new *render*, counted the same way the zeros were. In
    // the compiled build the consumer's `useContext` call survives and its result
    // is a dependency (`$[1] !== value?.loans`), so the zero is conditional on the
    // data holding still rather than the component being frozen out.
    expect(count(changed, "e1-consumer")).toBe(1);
    expect(count(changed, "e1-provider")).toBe(1);
    expect(screen.getByText("e1:drill/5,saw/7")).toBeTruthy();
  });
});
