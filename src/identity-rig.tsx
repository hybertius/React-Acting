import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { hit } from "./counter";

// Probe 1: dispatch identity. Three things carry the name `dispatch` and only two
// of them are functions React returned.
//
// The rig reports its values out and compares them in the test, because a
// component that writes module state from its own body is one the compiler
// declines to transform at all — measured 2026-12-21, the emitted body came back
// verbatim with no `react/compiler-runtime` import. Such a rig would report
// "different every render" in the compiled build for the wrong reason. Each value
// is passed as its own argument rather than one object, so there is no wrapper for
// a cache to freeze and hand back as a false match.

type Action = { type: "tick" };
type Sender = (action: Action) => void;
type Updater = (updater: (n: number) => number) => void;
type Value = { count: number; dispatch: Sender };

export type Report = (send: Sender, setNote: Updater, closure: Sender, pinned: Sender, literal: Value) => void;

function tickCount(count: number, action: Action): number {
  return action.type === "tick" ? count + 1 : count;
}

export function IdentityProbe({ report }: { report: Report }) {
  hit("identity-probe");

  // `note` drives the re-render and sits outside the value object on purpose, so
  // every compared render is one where the state the value carries held still.
  const [note, setNote] = useState(0);
  const [count, send] = useReducer(tickCount, 0);
  const dispatch = (action: Action) => send(action);
  const pinned = useCallback((action: Action) => send(action), []);
  const literal = { count, dispatch };

  report(send, setNote, dispatch, pinned, literal);

  return (
    <div>
      <button type="button" onClick={() => setNote((n) => n + 1)}>
        bump
      </button>
      <button type="button" onClick={() => dispatch({ type: "tick" })}>
        tick
      </button>
      <p>{`note=${note}`}</p>
      <p>{`count=${count}`}</p>
    </div>
  );
}

// The fourth shape, added 2026-12-21 because the first probe could not name its own
// cause. `IdentityProbe` differs between `dispatch` and `pinned` in two ways at once
// — the wrap, and whether the value reaches JSX — so it can report that one was
// pinned and the other was not without saying which difference did it. This is the
// full 2x2: bare and wrapped, each once reaching JSX and once escaping only.

export type ShapeReport = (
  bareJsx: Sender,
  wrappedJsx: Sender,
  bareEscape: Sender,
  wrappedEscape: Sender,
) => void;

export function ShapeProbe({ report }: { report: ShapeReport }) {
  hit("shape-probe");

  const [note, setNote] = useState(0);
  const [count, send] = useReducer(tickCount, 0);

  const bareJsx = (action: Action) => send(action);
  const wrappedJsx = useCallback((action: Action) => send(action), []);
  const bareEscape = (action: Action) => send(action);
  const wrappedEscape = useCallback((action: Action) => send(action), []);

  // The two escape cells appear *only* here. If they leak into the returned tree the
  // whole probe collapses back into the JSX-reachable pair and says nothing.
  report(bareJsx, wrappedJsx, bareEscape, wrappedEscape);

  return (
    <div>
      <button type="button" onClick={() => setNote((n) => n + 1)}>
        shape-bump
      </button>
      <button type="button" onClick={() => bareJsx({ type: "tick" })}>
        use-bare
      </button>
      <button type="button" onClick={() => wrappedJsx({ type: "tick" })}>
        use-wrapped
      </button>
      <p>{`shape-note=${note}`}</p>
      <p>{`shape-count=${count}`}</p>
    </div>
  );
}

// The fifth shape, added 2026-12-21 because the 2×2 above can only speak about values
// nothing downstream needed. React's own reason for keeping `useMemo`/`useCallback`
// under the compiler is a memoised value that feeds an *effect dependency*, and neither
// rig here has an effect in it. This probe asks whether the reachability rule from
// `ShapeProbe` survives the place where identity is observable as behaviour: an effect
// that re-runs is a side effect, not a lost optimisation.
//
// The counting is done by the effect body calling out, never from the render path, so
// this component stays inside the compiler's reach. `tools/check-compiler.mjs` proves
// that per file; if it stops reporting this one as transformed, the numbers below mean
// nothing.

export type EffectCell =
  | "dep-wrapped"
  | "dep-bare"
  | "dep-memo"
  | "dep-both"
  | "dep-changes"
  | "dep-equal";
type Firer = (cell: EffectCell, dep: unknown) => void;

export function EffectProbe({ fire }: { fire: Firer }) {
  hit("effect-probe");

  const [note, setNote] = useState(0);
  const [count, send] = useReducer(tickCount, 0);

  // dep-wrapped: the hook used for its documented reason. dep-bare: the same position
  // with no hook, which is what the unoptimised code looks like. dep-memo: a memoised
  // value rather than a function, matching React's own wording ("a memoized value").
  const wrapped = useCallback((action: Action) => send(action), []);
  const bare = (action: Action) => send(action);
  const memoed = useMemo(() => ({ via: "memo" }), []);

  // The discriminator. This one reaches the returned tree *and* an effect, so it can
  // tell whether the slots follow the cached JSX and the effect inherits stability, or
  // whether the dep array is held on its own. If dep-wrapped and dep-both disagree,
  // reachability is not the whole rule.
  const both = useCallback((action: Action) => send(action), []);

  // The staleness guard, and the reason this probe cannot be read from its own zeros
  // alone. This dep genuinely changes, so an effect that stops firing here is a frozen
  // cache rather than a pinned identity — the mutation-plus-memoisation trap.
  const shifting = { note };

  // The case React's own wording points at: a dependency that changes without meaning.
  // Fresh identity every render, identical contents, because the effect reads none of
  // what moved. Hand-written, this re-fires the effect for nothing; `useMemo` is the
  // stated fix. Whether the build needs one is what this cell asks.
  const equal = { count };

  // Each value's only use-site is the dep array below it — none of them reach the
  // screen, and none of them are handed to a render-phase callback, because a value
  // that escapes into `report` is the case `ShapeProbe` already measured and behaves
  // differently. `fire` is called from inside the effect so the test can read the
  // identity without becoming a use-site itself.
  useEffect(() => fire("dep-wrapped", wrapped), [wrapped]);
  useEffect(() => fire("dep-bare", bare), [bare]);
  useEffect(() => fire("dep-memo", memoed), [memoed]);
  useEffect(() => fire("dep-both", both), [both]);
  useEffect(() => fire("dep-changes", shifting), [shifting]);
  useEffect(() => fire("dep-equal", equal), [equal]);

  return (
    <div>
      <button type="button" onClick={() => setNote((n) => n + 1)}>
        effect-bump
      </button>
      <button type="button" onClick={() => both({ type: "tick" })}>
        effect-tick
      </button>
      <p>{`effect-note=${note}`}</p>
      <p>{`effect-count=${count}`}</p>
    </div>
  );
}
