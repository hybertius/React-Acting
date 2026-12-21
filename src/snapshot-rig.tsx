import { hit } from "./counter";

// Row eleven: the snapshot nobody reconciles. PARKED's oddity 1 says a loan that stores a whole object
// keeps the price as of the moment it was saved while the grid renders freshly fetched items — two
// views of one fact, with nothing reconciling them. It was reasoned from reading and never measured,
// because the app-shaped version needs the reload boundary of a persistence layer.
//
// A JSON round-trip reproduces that boundary in one line and needs no storage to explain it: value
// survives, identity does not. Three ways to hold the same fact are then measured against two ways
// a refetch can arrive — allocating a new object, or writing into the one already handed out:
//
//   snapshot   — the loan carries its own copy (`JSON.parse(JSON.stringify(...))` at save time).
//   aliased    — the loan carries the fetched reference, which is what a base without persistence does.
//   reconciled — the total looks the item up by `id` in the live list before it prices anything.
//
// `HeldProbe` reads only `loans` for the total and only `catalog` for the card, so the two figures sit
// in two regions with different free variables — row ten's finding, used on purpose here instead of
// inferred from a shared block. `ReconciledProbe` reads both, so its region has both keys.
//
// Counting stays inside the calculations, and both figures are read back from the returned tree: a
// value that only reaches a callback is not cached at all (row ten), and a keeper is what makes a
// guard exist. Every zero below therefore has a DOM text beside it.
//
// Measured. The copy is stale in either build and under either refetch — a second fact does not
// rejoin the first. What differs between builds is the *live* view: `cardPrice` is emitted as
// `if ($[0] !== catalog)`, keyed on the array's identity and not on the price it reads, so an
// in-place refetch leaves the card printing the old number where the control build prints the new
// one. And the reconciliation, which is the fix, fails the same way once both identities hold:
// control runs it and shows the new total, the build never calls it and shows the old one.

export type SnapItem = { id: number; namn: string; pris: number };
export type SnapLoan = { item: SnapItem; days: number };

/** The save boundary: a whole-object copy through JSON. */
export function spara(loan: SnapLoan): SnapLoan {
  hit("spara");
  return { item: JSON.parse(JSON.stringify(loan.item)) as SnapItem, days: loan.days };
}

function cardPrice(catalog: SnapItem[]): number {
  hit("kort");
  return catalog[0].pris;
}

function heldPrice(loans: SnapLoan[]): number {
  hit("held");
  const loan = loans[0];
  return loan.item.pris * loan.days;
}

function livePrice(loans: SnapLoan[], catalog: SnapItem[]): number {
  hit("reconciled");
  const loan = loans[0];
  const fresh = catalog.find((c) => c.id === loan.item.id);
  return (fresh ? fresh.pris : loan.item.pris) * loan.days;
}

export function HeldProbe({ loans, catalog }: { loans: SnapLoan[]; catalog: SnapItem[] }) {
  hit("probe-held");
  return (
    <div>
      <p>{`snap-kort=${cardPrice(catalog)}`}</p>
      <p>{`snap-held=${heldPrice(loans)}`}</p>
    </div>
  );
}

export function ReconciledProbe({ loans, catalog }: { loans: SnapLoan[]; catalog: SnapItem[] }) {
  hit("probe-reconciled");
  return (
    <div>
      <p>{`snap-kort=${cardPrice(catalog)}`}</p>
      <p>{`snap-held=${livePrice(loans, catalog)}`}</p>
    </div>
  );
}
