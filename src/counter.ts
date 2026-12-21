const counts = new Map<string, number>();

// Called as the first statement of a component body, so a hit is a body
// execution — a render — not the creation of an element for that child.
export function hit(key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

export function read(): Record<string, number> {
  return Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export function reset(): void {
  counts.clear();
}
