import { createContext, memo, useCallback, useContext, useMemo, useReducer, useState } from "react";
import { hit } from "./counter";

// The context group: three provider shapes, one `memo`'d consumer. Merged from
// PARKED probes 4 and 5, which share this apparatus.

type Loan = { title: string; due: number };
type Action = { type: "extend"; title: string };

type ThingValue = {
  loans: Loan[];
  dispatch: (action: Action) => void;
};

const ThingContext = createContext<ThingValue | null>(null);

const LOANS: Loan[] = [
  { title: "drill", due: 3 },
  { title: "saw", due: 7 },
];

function extendLoans(loans: Loan[], action: Action): Loan[] {
  if (action.type !== "extend") return loans;
  return loans.map((loan) => (loan.title === action.title ? { ...loan, due: loan.due + 1 } : loan));
}

const Consumer = memo(function Consumer({ tag }: { tag: string }) {
  const value = useContext(ThingContext);
  hit(`${tag}-consumer`);
  const loans = value?.loans ?? [];
  return <span>{`${tag}:${loans.map((l) => `${l.title}/${l.due}`).join(",")}`}</span>;
});

function Controls({ tag }: { tag: string }) {
  const value = useContext(ThingContext);
  if (!value) return null;
  const { dispatch } = value;
  return (
    <button type="button" onClick={() => dispatch({ type: "extend", title: "drill" })}>
      {`${tag}-extend`}
    </button>
  );
}

type VariantProps = { tag: string; note: number };

// E1 — the shape the course app ships: a hand-written dispatch closure and a
// fresh object literal handed to `value` on every render.
export function ThingProviderE1({ tag, note }: VariantProps) {
  const [loans, send] = useReducer(extendLoans, LOANS);
  hit(`${tag}-provider`);
  const dispatch = (action: Action) => send(action);

  return (
    <div data-testid={tag}>
      <span>{`${tag}-note-${note}`}</span>
      <ThingContext.Provider value={{ loans, dispatch }}>
        <Consumer tag={tag} />
        <Controls tag={tag} />
      </ThingContext.Provider>
    </div>
  );
}

// E2 — the folk fix. `dispatch` is pinned, the object is still rebuilt, and the
// consumer compares the object.
export function ThingProviderE2({ tag, note }: VariantProps) {
  const [loans, send] = useReducer(extendLoans, LOANS);
  hit(`${tag}-provider`);
  const dispatch = useCallback((action: Action) => send(action), []);

  return (
    <div data-testid={tag}>
      <span>{`${tag}-note-${note}`}</span>
      <ThingContext.Provider value={{ loans, dispatch }}>
        <Consumer tag={tag} />
        <Controls tag={tag} />
      </ThingContext.Provider>
    </div>
  );
}

// E3 — the object itself is held, so identity survives a parent render.
export function ThingProviderE3({ tag, note }: VariantProps) {
  const [loans, send] = useReducer(extendLoans, LOANS);
  hit(`${tag}-provider`);
  const value = useMemo(() => ({ loans, dispatch: send }), [loans, send]);

  return (
    <div data-testid={tag}>
      <span>{`${tag}-note-${note}`}</span>
      <ThingContext.Provider value={value}>
        <Consumer tag={tag} />
        <Controls tag={tag} />
      </ThingContext.Provider>
    </div>
  );
}

export function ContextRig() {
  const [note, setNote] = useState(0);
  hit("context-parent");

  return (
    <div>
      <button type="button" onClick={() => setNote((n) => n + 1)}>
        bump
      </button>
      <ThingProviderE1 tag="e1" note={note} />
      <ThingProviderE2 tag="e2" note={note} />
      <ThingProviderE3 tag="e3" note={note} />
    </div>
  );
}
