# React-Acting
React-Acting

Measurements of React behaviour that the course repos can't show, written beside the notes in
`C:\Qoder Workspaces\React-Testing`.

## React Compiler, one fixture, two builds

`src/fixture.tsx` renders a parent with unrelated state and six groups of children. The only difference
between the groups is whether the child is wrapped in `memo` and whether its handler prop is a stable
function or a fresh arrow. Counts are taken inside the child bodies, so a number is a render, not an
element.

```
npm run check:compiler   # proves the babel plugin transformed the fixture
npm test                 # control build, no compiler
npm run test:compiler    # same source, compiler added
```

Recorded 2026-12-21, React 19.3.1, `babel-plugin-react-compiler` 1.0.0 with `target: "19"`, StrictMode
off, jsdom. Child bodies run per three parent re-renders:

| group | child | handler prop | uncompiled | compiled |
|---|---|---|---|---|
| A1 | plain | stable | 3 | 0 |
| A2 | plain | fresh arrow | 3 | 0 |
| B1 | `memo` | stable | 0 | 0 |
| B2 | `memo` | fresh arrow | 3 | 0 |
| C | plain, prop changes | — | 3 | 3 |
| D | plain / `memo`, handler closes over `bump` | fresh arrow | 3 | 3 |

The zeros are only meaningful with the last two rows: the parent still re-renders, a changing prop still
reaches the screen, and a click still reports the value at click time rather than at mount.

## Context, three provider shapes, same two builds

`src/context-rig.tsx` adds a provider above a `memo`'d consumer that reads only the state, so the only thing
that can re-render the consumer is the identity of the `value` object. `note` changes on the parent, `loans`
never does. Recorded 2026-12-21 the same way, three provider re-renders with the state unchanged:

| variant | provider shape | uncompiled | compiled |
|---|---|---|---|
| E1 | literal `value={{ loans, dispatch }}`, hand-written closure | 3 | **0** |
| E2 | `useCallback` on `dispatch`, value still a literal | 3 | **0** |
| E3 | `useMemo` on the value object | 0 | 0 |

Uncompiled, this is the documented behaviour: `memo` does not stop children receiving fresh context values,
and the object is what a consumer compares, so `useCallback` alone moves the count by zero. Compiled, all
three land on 0 — the emitted provider caches the literal behind a check on `loans` alone, having pinned the
`action => send(action)` closure to a run-once block. The provider-identity story is then a property of the
build, not of the choice.

In the consumer, the `useContext` call itself is not cached and its result is a real dependency
(`$[1] !== value?.loans`), which is what makes the zeros safe to read. `src/context.test.tsx` asserts that
rather than assuming it: after the three no-op renders, a dispatch that *does* change `loans` gives the
consumer one render and the new value on screen, in both builds.

## Dispatch identity, same two builds

`src/identity-rig.tsx` collects the functions a component holds across three renders and the test compares
them with `Object.is`. Recorded 2026-12-21 — same means identical to the mount render, different means a new
function:

| subject | uncompiled | compiled |
|---|---|---|
| `useReducer`'s `dispatch` | same | same |
| `useState`'s `setNote` | same | same |
| hand-written `const dispatch = (action) => send(action)` | **different** | **same** |
| `useCallback((action) => send(action), [])` | same | **different** |
| the value literal `{ count, dispatch }` | different | different |

The two functions React returned are stable in both builds; the closure named after them is not, uncompiled.
Compiled, the bare arrow is lifted into a run-once cache and the `useCallback` the source asked for is
removed and left to allocate — so an identity assertion is a claim about a build, not about the code. The
last row is the rig, not a provider: the object escapes into the reporting callback, and `src/context-rig.tsx`
shows the same literal cached in JSX position.

The rig reports its values out rather than storing them in module state, because a component that writes
module state from its body is one the compiler leaves verbatim — measured, and it made the first version of
this probe unable to see the thing it was built to see.

**Bound on row four.** React's own page keeps the hooks available: `useMemo` and `useCallback` "can continue
to be used with React Compiler as an escape hatch to provide control over which values are memoized", and the
use case it names there is **an effect dependency**. This rig has no effect in it, so the row records a wrap
removed where nothing needed its identity — not the escape hatch failing. The longer read, including the
quotation checks on that page, is the thirteenth column in `React-Testing/NOTES.md`.

**And one attribution here is not supported.** `dispatch` and `pinned` differ in two ways, not one: the wrap,
and the fact that `dispatch` reaches a JSX handler while `pinned` reaches only the reporting callback. A
scratch transform of a component where *both* arrows are used in JSX pins both of them, wrap included. So
"the `useCallback` is removed" describes this output, not a rule — the slots follow what the cached JSX needs,
not what the source asked for. The rig needs a third shape before it can name the cause.

### The 2×2 that names it

Added the same day rather than left as a scratch run. `ShapeProbe` holds four arrows — bare and
`useCallback`-wrapped, each once reaching the returned tree and once reaching only the reporting call — and
`src/identity.test.tsx` compares all four against the mount render in both builds:

| cell | uncompiled | compiled |
|---|---|---|
| bare, reaches JSX | different | same |
| `useCallback`, reaches JSX | same | same |
| bare, escapes only | different | different |
| `useCallback`, escapes only | same | **different** |

Uncompiled, the wrap decides and the use-site does not. Compiled it is exactly inverted: the wrap decides
nothing and the use-site decides everything. The emitted body contains no `useCallback` call at all — both
hooks become plain arrow allocations, the two the cached buttons close over are lifted into sentinel slots, and
the two that only escape keep allocating. So the `different` in row four of the table above means *nothing
downstream needed this value*, not *the compiler refused the memoisation you asked for*.

Still untested, and it is the case React names for keeping the hooks: a memoised value feeding an **effect
dependency**. Neither rig has an effect in it.

### The effect dependency case, added the same day

The caveat above is closed by `EffectProbe` in `src/identity-rig.tsx`. Five values, each whose only use is an
effect dep array, and the effect calls out to the test when it runs — never during render, so the component
stays inside the compiler's reach. Numbers are extra effect runs after two re-renders:

| cell | dep value | reaches JSX? | uncompiled | compiled |
|---|---|---|---|---|
| `dep-wrapped` | `useCallback` arrow | no | 0 | 0 |
| `dep-bare` | plain arrow | no | 2 | **0** |
| `dep-memo` | `useMemo` object | no | 0 | 0 |
| `dep-both` | `useCallback` arrow | yes, as a handler | 0 | 0 |
| `dep-changes` | plain object over the changing `note` | no | 2 | **2** |
| `dep-equal` | plain object over the `count` that never moves | no | **2** | **0** |

React's stated reason for keeping the hooks under the compiler is this position, and here the hooks buy
nothing measurable: the compiled build produces the same fire counts with no `useCallback` and no `useMemo`
in the emitted body at all. It gets there by putting each dep **array** in a run-once slot —
`$[8] === sentinel -> [wrapped]`, `$[11] === sentinel -> [bare]` — so the bare arrow is pinned without ever
having been wrapped.

Last row is the guard, and it is what makes the four zeros mean stability rather than a frozen cache: an
array built from a value that genuinely changes sits behind a dependency check (`$[21] !== shifting`), and
the effect re-fires in both builds.

**This narrows a claim above.** The 2×2 section says the use-site decides, read as reachability from the
cached JSX. The dep array is a second kind of reachability that also forces a slot, and a render-phase
callback — the `report` escape in `ShapeProbe` — forces none. So "nothing downstream needed this value"
should be read as "nothing downstream that the build has to keep still", which an effect clearly is.

Still untested, and it is the wording React actually uses ("dependencies do not *meaningfully* change"): an
object rebuilt every render whose contents stay the same — `{ count }` while `note` is what moves. One line
to add, and it is the case where a hand-written `useMemo` would have to win on its own terms.

### Row six, added after that line was written

It was one line, and it does not win. `equal = { count }` while `note` is what moves: the control build fires
the effect **twice** with the contents logged as `[0, 0, 0]` at every one of those runs — a new object whose
every field is identical, so both extra runs are the effect firing for nothing. The compiled build fires it
**zero** times with no hook written anywhere. The emitted allocation is keyed on the data rather than on the
render:

```js
if ($[6] !== count) { t6 = { count }; $[6] = count; $[7] = t6 }   // the object, keyed on count
if ($[28] !== equal) { t18 = [equal]; /* ... */ }                 // the dep array, keyed on the box
```

That is the `useMemo(() => ({ count }), [count])` an author would have had to declare, written by the build
with the dependency *derived* instead of listed — and a derived list cannot be wrong. React's `Object.is`
comparison cannot see contents at all, which is what "meaningfully" is doing in the sentence: the meaning lives
with the author, and the hook is how it gets handed down.

**Slot numbers in the section above are from the five-cell output.** Adding the sixth cell moved them: the
dep arrays now sit at `$[10]`/`$[13]`/`$[16]`/`$[19]` as sentinels, with `$[23] !== shifting` and
`$[28] !== equal` as checks. The reads stand.

**Where the sentence lives, and that matters more than the row.** It is on the compiler *introduction* page
under "What should I do about `useMemo`, `useCallback`, and `React.memo`?" — one paragraph after *"In most
cases, this memoization will be as precise, or moreso, than what you may have written."* Their own preceding
sentence makes the named hatch redundant, and nothing in that section reports what the build does in the
position they name. Meanwhile the hook pages themselves soften it in *"Preventing an Effect from firing too
often"*: `/reference/react/useCallback` ends it with *"**However, it's even better to remove the need for a
function dependency.** Move your function inside the Effect"*, and `/reference/react/useMemo` adds the reason —
*"since `useMemo` is performance optimization, not a semantic guarantee, React may throw away the cached value
if there is a specific reason to do that. This will also cause the effect to re-fire"*. That last sentence is on
the `useMemo` page only. Both pages also carry, under Caveats, that React *"will not throw away the cached
value"* — *cached function* on that one — *"unless there is a specific reason to do that"*, which is the
mechanism the hatch rests on and the one this rig cannot test. So the compiler-page hatch leans on a stability
the hook page declines to promise, and points away from the hook for the real fix.

Two limits on that read: the rig cannot test cache-discard, because nothing here suspends, so React's
"may throw away the cached value" stays a docs claim and not a measurement. And that section's other line —
*"removing it can change compilation output"* — is true here in the weak form only: dropping the wrap changed
which slots got written, not any observable count.

### Row seven: the cost of a calculation, added after that

The claim still untested is the other half of the same paragraph. The compiler page says expensive calculations
"also get memoized"; the hooks' page says from the other side that the compiler *"only memoizes React components
and hooks, not every value or function created during a React function"*. `src/cost-rig.tsx` computes one
4096-iteration expression three ways from a `seed` that never moves, and `hit()` inside the function counts
*runs of the work* rather than renders. Two extra renders, numbers are runs in that phase alone:

| cell | where the result goes | control | compiled |
| --- | --- | --- | --- |
| `cost-bare-escape` | unwrapped, only handed to the report callback | **2** | **0** |
| `cost-hook-escape` | `useMemo(…, [seed])` | 0 | 0 |
| `cost-bare-jsx` | unwrapped, read by the returned tree | **2** | **0** |

**Yes — the work is cached in every position, including the two nothing downstream has to receive.** So the
reachability rule from row five is about *identity*, not about whether the calculation happens: a bare value
that only escapes a call gets no slot for its object, and still gets swept into a block that keeps it from
being computed. On cost, as on identity, the `useMemo` buys nothing in this build.

**The bigger find is in the emit, and it was not what the row asked.** `report(...)` was pulled into the same
guarded region as the calculations:

```js
if ($[0] !== report || $[1] !== seed) {
  const bareEscape = expensive(seed, "cost-bare-escape");
  let t1;
  if ($[3] !== seed) { t1 = expensive(seed, "cost-hook-escape"); $[3] = seed; $[4] = t1 } else { t1 = $[4] }
  const hookEscape = t1;
  bareJsx = expensive(seed, "cost-bare-jsx");
  report(bareEscape, hookEscape, bareJsx);            // the call is inside the region
  $[0] = report; $[1] = seed; $[2] = bareJsx;
} else { bareJsx = $[2] }
```

That says two things, one about this repo and one about the build.

*Rig.* A render-phase callback can be skipped whole. Control called `report` three times across those renders,
compiled called it once — at mount. Any probe that measures by handing values to the parent goes silent on
exactly the renders under test, and its "compiled" column would be a null read dressed as a zero. This sits
beside the self-instrumentation trap already recorded: the count came from `hit()` inside `expensive`, which
the emit leaves outside the region, and the `seen` rows are kept only to show the value arriving unchanged.

*Build.* The region is keyed on `report` too, so an unstable callback prop governs cache for work that never
reads it. Churn phase — same `seed`, three fresh function props: both bare cells run again (**2**) and the hook
cell does not (**0**), in either build. Control reaches those numbers by caching nothing; the compiled build
reaches them by invalidating on something the calculation does not depend on. The hand-written dependency
array is keyed on what the author listed, the region on every free variable it touches, which makes this the
first measurement here where *"precise control"* is literally the better cache. Skipping the call is also what
purity-as-precondition looks like from underneath: render is assumed free of visible effect, so a side-effecting
call in a render body is not guaranteed to run. The Rules forbid that call anyway — the rule is doing the work,
not the author.

Staleness guard, both builds: moving `seed` from 7 to 8 re-ran all three cells and the new result reached the
screen (`cost-jsx=192775`), so the zeros above are skipped work and not a frozen cache. Limits: one component,
`expensive` is a module function the compiler cannot see inside, and `tools/check-compiler.mjs` covers this
file on its own (`changed: true`, 2998 → 3378 bytes, `memoSlots` 2, `cachedOnceBlocks` 1, `dependencyChecks` 7,
runtime import `react/compiler-runtime`).

### What the rest of the emit says, after the section above

One claim in the draft of this section had to be dropped, and it is worth keeping the dropping. I wrote that the
compiled build never re-rendered on those clicks — memoized `setNote` returning the `note` it already held, so the
"3 calls vs 1" was React bailing the component rather than a cache holding. It isn't. The `bodies` field of the
first log reads **2 in both builds** and `cost-note=2` is on the screen in both: the component ran, the state
moved, and the parent was still not called. The hole is the *call* sitting inside the cached region, not the
render. A fresh thread should get that from the counter and not from the emit alone.

What the rest of the block actually shows is narrower than a slot per value. Only the hooked calculation has one:

```js
if ($[0] !== report || $[1] !== seed) {
  const bareEscape = expensive(seed, "cost-bare-escape");   // plain statement, no slot
  if ($[3] !== seed) { t1 = expensive(seed, "cost-hook-escape"); ... }   // the only inner key
  bareJsx = expensive(seed, "cost-bare-jsx");               // plain statement, no slot
  report(bareEscape, hookEscape, bareJsx);
  $[0] = report; $[1] = seed; $[2] = bareJsx;               // $[2] is what the JSX reads
}
```

So the two unwrapped calls are not memoized in their own right at all — they are cached *by membership*, for as
long as the region's guard holds. That is why the churn phase reads 2/0/2 rather than 2/0/0: when `report` moves,
the block re-runs and both bare cells run with it, while the inner key on `seed` keeps the hooked one out. The
build's unit of caching here is the statement group, and the author's unit is the value — which is the same
difference row six found in the dependency list, arriving from the other direction.

The three results are read by exactly one thing, so one guard decides all three. Whether that still holds when
the same expression feeds several separate use-sites is the next thing to measure here, not a conclusion.

### Row eight: Fire Exit

Dag 07 follow-up A was a note about shape, not behaviour: the course hook keeps a counter whose only job is to
change — declared, listed as a dependency, written by a function, and read by nothing. Sloth asked for it rebuilt
here rather than imported, so no course code crosses into this repo, and named **Fire Exit**: the row and the
function carry the same name, and the measurement is simply *how many times it gets used*. `src/fire-rig.tsx` is
that shape — `fireExit()` sets a status and bumps a counter, an effect depends on the counter and never mentions
it, and the returned tree shows only the status.

One press, counted from inside each function rather than from the render:

| what | control | compiled |
| --- | --- | --- |
| component bodies | 2 | 2 |
| `fireExit` runs | 1 | 1 |
| effect re-runs | 1 | 1 |
| effect cleanups | 1 | 1 |
| promise settled, state written | 1 | 1 |
| identity of `fireExit` across renders | `new` every render | `same`, allocated **once ever** |

**The trigger costs the same in both builds and nothing skips it.** Two renders per press — the two `set` calls
inside `fireExit` batch into one, and the settled promise writes a second — one effect re-run, one cleanup. The
compiler neither makes the fire exit cheaper nor stops it working, which matters because the state it feeds *has
no reader*: `useState(0)` survives the transform untouched, and the emitted dep array is keyed on the value
(`if ($[2] !== forsok) { t3 = [forsok] }`), so a trigger nothing looks at still triggers. Row six's derived
dependency, arriving for a counter nobody reads.

**What does change is allocation.** `fireExit` is emitted inside a run-once sentinel block, not a dependency
check: `if ($[0] === Symbol.for("react.memo_cache_sentinel")) { t1 = function fireExit() {...} }`. It closes over
two stable setters and nothing else, so the build decides it never needs to exist twice. Uncompiled it is a new
function on every render — which is exactly the case row five's reachability rule predicts, since the returned
tree reads it, and the strongest form of that pinning: once, rather than per-change.

**Why the mount form had to be measured, and what it says about follow-up B.** An earlier reading of the course
hook reported that StrictMode produced one fetch and no abort, while an isolated effect probe in the same runner
reported two setups and one cleanup. The difference was not React and not the build — it was how the tree got
mounted. `render(<FireExitProbe/>, { wrapper: StrictMode })` gives 4 bodies, **1** setup, **0** cleanups.
`render(<StrictMode><FireExitProbe/></StrictMode>)` gives 4 bodies, **2** setups, **1** cleanup. Identical in both
builds. So StrictMode's double render was on either way and only the effect half moved, which means the abort
that follow-up B's guard exists for *is* reachable in the app's own mounting form (`src/main.tsx` nests the tree)
and was invisible in a test that handed StrictMode to Testing Library as an option. Follow-up B's premise stands;
the harness was the thing that failed to show it.

Limits: `fireExit` closes over setters only, which is the easiest possible case for the build — a trigger that
captured a prop would not be allocated once; the settled promise stands in for a fetch, so there is no real
request to abort here, only the cleanup that would cancel one; and the counter is jsdom, one component, no
suspense.



### Row nine: the door, tested from the other side

Follow-up B, mounted the way row eight said it had to be mounted. `src/abort-rig.tsx` rebuilds the fetch shape —
a promise that rejects **only while it is pending**, an effect that starts it and aborts in its cleanup, and the
guard itself as a prop with two values, `guarded` and `unguarded`. Nothing was edited in the course repo to find
out whether the early return matters; the two modes sit in one rig and the numbers decide.

`runs` is `[probe, effect, cleanup, start, ok, catch, return, fel, klar]`:

| how it is mounted | mode | runs | statuses the effect reported |
| --- | --- | --- | --- |
| plain | guarded | 2,1,0,1,1,0,0,0,1 | laddar → klar |
| plain | unguarded | 2,1,0,1,1,0,0,0,1 | laddar → klar |
| StrictMode inline | guarded | 4,2,1,2,1,**1,1**,0,1 | laddar, laddar → klar |
| StrictMode inline | unguarded | 6,2,1,2,1,**1,0**,**1**,1,1 | laddar, laddar, **fel** → klar |
| retry after settle | guarded | 2,1,1,1,1,0,0,0,0 | nothing new |

**The guard has work to do in exactly one of those rows.** A rejection reaches the `catch` only where a cleanup
cancelled a request that was still in flight — the double mount. On a plain mount the cleanup never runs mid-flight
(count 0), and on a retry whose previous request had already settled it runs but too late: cleanup 1, catch 0,
return 0. That is follow-up B stated as a measurement rather than a suspicion — the shape the existing test uses,
fail then retry, cancels a finished request, so the early return is not merely untested, it is unreachable from
that direction.

**And the thing the guard prevents is now counted instead of reasoned about.** Unguarded, the error status is shown
for one render before the retry resolves: `laddar, laddar, fel, klar`, two extra bodies and one extra reported
status. Guarded, `fel` never appears. Same tree, same StrictMode, one prop different.

**Both builds agree on every digit of all five rows.** Memoization has nothing to grip here: the work is a promise
the compiler cannot see inside, and the state writes happen in its callbacks, so there is no value whose identity
or cost could be cached. Row eight reached the same conclusion from the other side — the trigger costs the same and
only its allocation differs.

One honesty note about the numbers. The counts are taken after the reporting effect, not after the DOM text changes.
Read on the DOM alone, the plain-mount case failed once in four runs, because the tally for the last render had not
landed yet; the wait is on the reported status now, and four consecutive runs came out identical in both builds.


### Row ten: two siblings, and which one is the parent

Row seven left three calculations in one block, all keyed on the same value, so the block could not say whether the
build guards a calculation *for its own input* or for whatever shares its region. `src/sibling-rig.tsx` separates the
inputs — `alpha` and `beta`, moved one at a time with the counters cleared between phases — and gives them two
consumer shapes: `SharedProbe`, where both results flow into one callback, and `TreeProbe`, where the returned tree
reads each on its own.

`[first, second]` is the number of runs of the two calculations in the phase:

| shape | build | alpha moves | beta moves |
| --- | --- | --- | --- |
| one callback reads both | control | 1, 1 | 1, 1 |
| one callback reads both | compiled | 1, 1 | 1, 1 |
| the tree reads each | control | 1, 1 | 1, 1 |
| the tree reads each | compiled | **1, 0** | **0, 1** |

**The tree shape splits.** Two separate guards, `$[0] !== alpha` and `$[2] !== beta`, each keyed on its own input, so
moving one leaves the other untouched. The zeros are stability and not a frozen screen: the sibling's text held its
value while the other input moved, and both moved values reached the tree (`tree-a=184356` after alpha moves to 2,
with `tree-b` still on the value beta=1 produces).

**The shared shape moves together — for the wrong reason.** Both builds re-run both, which is what "one consumer,
two values" predicts, but the emit says the two never shared a region. `SharedProbe` compiles to `_c(1)`: one slot,
for the constant paragraph, with both `expensive` calls and the `report(a, b)` line sitting outside any guard. The
component has no cache to lose, so the numbers match the control exactly. Two values reaching one callback is not a
reason to keep either of them.

**That corrects the parent answer I gave with row nine.** The use-site does decide, and neither sibling is the
parent — but what the consumer decides is *whether a value has to survive the render*, not who shares a guard. A
block gets a dependency check because at least one member is kept; everything else in the block rides along on that
check. Row seven's bare escape cell was cached because the returned tree kept a sibling out of the same block, and
this row shows the case with no keeper at all: nothing is guarded, nothing is reused.

So the rule from rows five to eight survives, sharpened: a calculation whose only reader is the returned tree is
keyed on its own input and moves alone; a calculation whose only reader is a call the render keeps nothing from is
not keyed at all, in either build, and only an explicit hook makes it cheap.


### Row eleven: the snapshot nobody reconciles

PARKED's oddity 1, measured at last, and without a storage layer: `src/snapshot-rig.tsx` takes a whole-object copy
through `JSON.parse(JSON.stringify(...))`, which is the only thing the reload boundary actually contributed — value
survives, identity does not. Then one loan and one live list are rendered as two figures, the card (`snap-kort`) from
the fetched list and the total (`snap-held`) from what the loan holds, and the price of that id changes between the
two renders. Three ways the price can be held (`snapshot`, `aliased`, `reconciled` by `id`) against two ways a refetch
can arrive (`allocates` a new object, or writes into the one already handed out), with the loan array passed fresh
each render and then held stable.

`card / total`, then `[probe, kort, calc]` for the runs behind the second render:

| loan holds | refetch | `loans` | control | compiled |
| --- | --- | --- | --- | --- |
| snapshot | allocates | fresh | 20 / 30 · 1,1,1 | 20 / 30 · 1,1,1 |
| snapshot | in place | fresh | 20 / 30 · 1,1,1 | **10** / 30 · 1,**0**,1 |
| aliased | allocates | fresh | 20 / 30 · 1,1,1 | 20 / 30 · 1,1,1 |
| aliased | in place | fresh | 20 / 60 · 1,1,1 | **10** / 60 · 1,**0**,1 |
| snapshot, reconciled by id | allocates | fresh | 20 / 60 · 1,1,1 | 20 / 60 · 1,1,1 |
| snapshot, reconciled by id | in place | fresh | 20 / 60 · 1,1,1 | **10** / 60 · 1,**0**,1 |
| snapshot | allocates | stable | 20 / 30 · 1,1,**1** | 20 / 30 · 1,1,**0** |
| snapshot | in place | stable | 20 / 30 · 1,1,1 | **10** / 30 · 1,**0**,**0** |
| snapshot, reconciled by id | allocates | stable | 20 / 60 · 1,1,1 | 20 / 60 · 1,1,1 |
| snapshot, reconciled by id | in place | stable | **20 / 60** · 1,1,1 | **10 / 30** · 1,**0**,**0** |

**The copy is stale in every build and every shape.** `snapshot` rows read 30 where the live list says 20 — that half
of the claim was never about React, and now it is not about reading either. The total is stale whether the refetch
allocates or mutates, because there is nothing to reconcile: two facts, one id.

**Without a persistence layer, aliasing goes stale too — but only against production-shaped fetching.** The `aliased`
rows hold the fetched reference. When the refetch allocates (what `res.json()` does on every call) the loan keeps the
old object and reads 30; when the refetch writes into the array it already handed out (what a module-level fixture
array does) the loan reads 60 with it. PARKED's line that the tests are more aliasing-prone than the app is now a row
in a table instead of a reading of two files.

**The two builds disagree about what the screen shows, and the stale one is the built one.** The card is emitted as
`if ($[0] !== catalog) { t1 = cardPrice(catalog) }` — keyed on the array's identity, not on the price it reads — so an
in-place refetch leaves the compiled build printing the old number where the control build prints the new one. Same
source, same state, different render. This is the tenth column's mutation twin measured a second time, with no `memo`
anywhere in the file: the build's own guard is the thing that holds.

**And the fix is not immune.** Reading by `id` is what `PrylKort.tsx` and `lanReducer.ts` do, and it holds the live
list as a free variable, so it moves whenever the list identity moves — 20/60 in both builds on an allocating refetch.
Under an in-place refetch with a stable loans array, the reconciled total is skipped whole: control runs it once and
shows 60, the build never calls it and shows 30. Correct code, wrong number, and the difference is the compiler.

**Staleness is cheaper than correctness, which is why a cost meter favours the bug.** Compare the two stable rows: the
held total skips its calculation (0) and prints the same old number it printed before, so nothing about the zero is a
lie; the reconciled total runs (1) and prints the right one. Every memoized path that goes stale does so by *not*
doing the work that would have caught it — so measuring saved milliseconds and measuring being wrong point in
opposite directions here, and the body count is identical in both builds for all ten rows. Nothing renders differently
because a value is old; nothing has to render. The only signal in the whole matrix is an assertion on the number.

One boundary to keep: mutating the contents of a prop while keeping its identity breaks a React contract, and nothing
here argues that the build owes you a re-read. What row eleven measures is how far the guards lean on that contract —
which is far enough that the compiled build can show an older price than the one it was handed.


### Row twelve: the same fault line outside React

Row eleven's mechanism was never a React mechanism, so the app-shaped half of PARKED's oddity 1 was measured a second
time in an app with no framework, no build step and no memoization at all. Acta Diurna is a static page whose entire
store is one browser's `localStorage`, and keeping a quotation writes exactly the pair row eleven is about
(`src/scripts/app.js:1267-1269`): `text: landing.text` — a copy of the words — sitting beside `sourceId: landing.id`
— a pointer to the living thing. The pile renders `stone.text` (`:1043`) while the line under it looks the source up
in `landings` and prints what it says *now* (`:1044`). Two facts, one id, and nothing between them.

Two probes, so neither the harness nor the compiler is doing the work. The headless one is
`tests/_snapshotDrift.test.mjs`, which lives in the Acta working copy rather than here because it composes that app's
own `src/scripts/*.js` into a `node:vm` tab, the way the repo's `reliability.test.mjs` already does. Four tests, all
passing; his own 87 pass untouched. The second pass ran in Chrome against a copy of `src/` served on a spare port, so
the numbers below came out of a real tab, a real click on *Keep this*, and a real `localStorage` entry.

One landing's wording changed after the stone was kept, in the headless probe:

| asked | measured |
| --- | --- |
| what the pile shows | the kept words; the new wording appears nowhere |
| what the attribution shows | the live title and author — no marker of a change |
| any warning raised | `stonesWarning`, `backupWarning`, `backupNotice` all null, 0 console errors |
| storage after the drift | byte-identical to before; the stone fields are `[createdAt, id, kind, sourceId, text]` |
| the export | `sources` maps to `[author, id, title, url]` (`:446-447`) — the text is not carried at all |
| the drifted file re-imported | parses, one stone kept, no warning |
| the same stone, `sourceId` no longer a landing | the whole file is rejected: `backup-invalid` (`:473`) |

Three builds in Chrome, same origin, same stored stone:

| build | the change | the landing screen | the pile |
| --- | --- | --- | --- |
| A | none | original wording | the kept stone agrees with it |
| B | that landing's `text` rewritten | new wording | **old words**, live attribution, no drift marker, no message |
| C | that landing's `id` renamed | renders as if nothing happened | **zero stones**, behind a read-failure warning |

The warning in C reads, in full: "Your pile could not be read. Nothing is being overwritten. The text you're writing
is still here." Its path is worth naming because it is the opposite design choice, made deliberately:
`isValidStoredStone` requires a `saved` stone's `sourceId` to still exist in `landings` (`:660-666`, the gate at
`:664-665`), `readStoredItems` throws if *any* item fails validation (`:208-211`), and `loadStones` catches,
flags `stonesReadable = false` and returns `[]`
(`:668-677`). The same throwing reader stands in front of every write, so a pile that cannot be read is also a pile
that cannot be overwritten — the bytes stay on disk untouched, exactly as the message says. One renamed archive page
costs the visitor their whole pile in that browser, and nothing is destroyed.

**Drift is invisible; disappearance is fatal.** Two words apart in the upstream content: rewrite the sentence and both
screens go on working while disagreeing with each other in front of the same person; change the identifier and the
app stops, loudly, and protects the data. The store has a hard check for "the page is gone" and no check at all for
"the page changed".

**The stamp was already there, and nothing read it.** A `saved` stone's `text` is written once, at keep time
(`:1267-1269`), and never written again anywhere in the file — the only other stone write is a fresh `kind: "own"`
record (`:1594`) — so the kept copy *is* the source's wording as of the day it was kept. The live landing sits in the
same bundle, one `landings.find` away from the line that prints the copy. Drift therefore needed no new field, no
digest, no version bump: the data was never the missing piece, the comparison was. Importing a drifted backup is
accepted (`:473` is not reached), while a stone whose source vanished fails the entire file — the loud path is the only
one the app had, and it had it for a check that a quieter one could have covered years earlier.

*(This section first said that nothing in storage or in the export held what the page said, which the code contradicts
at `:1269`; the correction is the row's real finding, so it is kept as a line rather than smoothed over.)*

**The compiler was never the cause; it was a way of seeing.** Row eleven needed two builds and an in-place mutation to
make a stale render observable, and the stale cell was the built one. Acta shows the same two-screen disagreement in
one build, on a plain click, with the staleness sitting in the data model instead of a `$[n] !== x`. That is the
stronger form of the row-eleven claim: memoization does not put a second fact where a copy was saved, it only decides
which of the two a given screen gets to read.

The fix, added to the fork the same evening (`Acta-Diurnas`): compare the two at render and say so. Five lines — one
`const drifted` in `renderPileScreen`, one paragraph of markup, one string per locale, one style rule — and every
stone already kept gains the marker on its next render, because the copy it was made of is what the marker reads.
Nothing renders differently because a value is old, in React or out of it. Something has to *look*.

*Dated 2026-12-21, later that evening:* both halves have moved since these probes. The drift fix is no longer
fork-only — cherry-picked onto the live app as `8e92859`, pushed, and published — and the copy's per-stone degradation
followed: a saved stone whose `sourceId` matches no landing now keeps its words and carries its own `pile.gone` note
(`tests/goneSource.test.mjs`, 7 cases) instead of blanking the pile. It went to the live app as `5becda3`, `ccfd2ae`
and `4dc8a83`, and the publish run of 2026-12-21 deployed it. The tables above stay as measured; "disappearance is
fatal" now describes the state before that change.
