import { memo, useCallback, useState } from "react";
import { hit } from "./counter";

type Pick = (label: string) => void;

type ChildProps = {
  item: string;
  onPick: Pick;
};

// The group lives in the label so a memoised handler that points at the wrong
// item shows up as wrong text rather than passing by coincidence.
const ITEMS = {
  A1: ["a1-alpha", "a1-beta", "a1-gamma"],
  A2: ["a2-alpha", "a2-beta", "a2-gamma"],
  B1: ["b1-alpha", "b1-beta", "b1-gamma"],
  B2: ["b2-alpha", "b2-beta", "b2-gamma"],
} as const;

function Child({ item, onPick }: ChildProps) {
  hit(item);
  return (
    <button type="button" onClick={() => onPick(item)}>
      {item}
    </button>
  );
}

const MemoChild = memo(Child);

// Props change here on every parent render, so a skip in this group is a bug,
// not an optimization. The counterweight to the four zero groups.
function ValueChild({ value }: { value: number }) {
  hit("c-dynamic");
  return <span>{`c-${value}`}</span>;
}

export function Rig() {
  const [bump, setBump] = useState(0);
  const [picked, setPicked] = useState("none");
  hit("parent");

  const pick = useCallback<Pick>((label) => setPicked(label), []);

  return (
    <div>
      <button type="button" onClick={() => setBump((n) => n + 1)}>
        bump
      </button>
      <p>{`bump=${bump}`}</p>
      <p>{`picked:${picked}`}</p>

      <div data-testid="A1">
        {ITEMS.A1.map((item) => (
          <Child key={item} item={item} onPick={pick} />
        ))}
      </div>

      <div data-testid="A2">
        {ITEMS.A2.map((item) => (
          <Child key={item} item={item} onPick={() => pick(item)} />
        ))}
      </div>

      <div data-testid="B1">
        {ITEMS.B1.map((item) => (
          <MemoChild key={item} item={item} onPick={pick} />
        ))}
      </div>

      <div data-testid="B2">
        {ITEMS.B2.map((item) => (
          <MemoChild key={item} item={item} onPick={() => pick(item)} />
        ))}
      </div>

      <div data-testid="C">
        <ValueChild value={bump} />
      </div>

      <div data-testid="D1">
        <Child item="d1-live" onPick={() => setPicked(`d1@${bump}`)} />
      </div>

      <div data-testid="D2">
        <MemoChild item="d2-live" onPick={() => setPicked(`d2@${bump}`)} />
      </div>
    </div>
  );
}
