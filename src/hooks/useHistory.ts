import { useEffect, useRef, useState } from 'react';

const LIMIT = 100;
const MERGE_MS = 1000;

/**
 * Undo / redo over a snapshot object. A change is recorded when any of its
 * values differs. `tag()` labels the next change: 'skip' is not recorded, and
 * changes with the same other label in quick succession become one step.
 */
export function useHistory<T extends object>(current: T, restore: (snapshot: T) => void, paused: boolean) {
  const last = useRef(current);
  const past = useRef<T[]>([]);
  const future = useRef<T[]>([]);
  const nextTag = useRef<string | null>(null);
  const merge = useRef<{ tag: string; at: number } | null>(null);
  const [, setVersion] = useState(0);

  useEffect(() => {
    if (paused) return;
    const before = last.current;
    const changed = (Object.keys(current) as (keyof T)[]).some((k) => current[k] !== before[k]);
    if (!changed) return;
    last.current = current;

    const tag = nextTag.current;
    nextTag.current = null;
    if (tag === 'skip') return;
    const now = Date.now();
    const joins = !!tag && merge.current?.tag === tag && now - merge.current.at < MERGE_MS;
    merge.current = tag ? { tag, at: now } : null;
    if (!joins) past.current = [...past.current.slice(1 - LIMIT), before];
    future.current = [];
    setVersion((v) => v + 1);
  });

  const travel = (from: typeof past, to: typeof past) => {
    const snapshot = from.current.pop();
    if (!snapshot || paused) return;
    to.current.push(last.current);
    last.current = snapshot;
    merge.current = null;
    restore(snapshot);
    setVersion((v) => v + 1);
  };

  return {
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    undo: () => travel(past, future),
    redo: () => travel(future, past),
    tag: (label: string) => {
      nextTag.current = label;
    }
  };
}
