// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useMemo, useRef, useState } from "react";

type Run = () => void | Promise<void>;

export interface Entry {
  /** Finishes the sentence "Undo …". */
  label: string;
  redo: Run;
  undo: Run;
}

/**
 * One line of history for everything, edits and layers alike.
 *
 * Steps run one after the other. Typing a layer through is faster than a render,
 * so nothing here waits for React and no key press gets lost.
 */
export function useHistory() {
  const past = useRef<Entry[]>([]);
  const future = useRef<Entry[]>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [, redraw] = useState(0);

  const enqueue = useCallback((job: Run): Promise<void> => {
    const next = queue.current.then(job);
    queue.current = next.catch(() => undefined);
    return next.finally(() => redraw((count) => count + 1));
  }, []);

  const run = useCallback((entry: Entry) => {
    const result = entry.redo();
    const keep = () => {
      past.current = [...past.current, entry].slice(-200);
      future.current = [];
      redraw((count) => count + 1);
    };
    if (!result) {
      keep();
      return Promise.resolve();
    }
    queue.current = result.catch(() => undefined);
    return result.then(keep);
  }, []);

  const undo = useCallback(
    () =>
      enqueue(async () => {
        const entry = past.current[past.current.length - 1];
        if (!entry) return;
        // Taken off first: a step the keyboard refuses must not block the rest.
        past.current = past.current.slice(0, -1);
        await entry.undo();
        future.current = [entry, ...future.current];
      }),
    [enqueue],
  );

  const redo = useCallback(
    () =>
      enqueue(async () => {
        const entry = future.current[0];
        if (!entry) return;
        future.current = future.current.slice(1);
        await entry.redo();
        past.current = [...past.current, entry];
      }),
    [enqueue],
  );

  const clear = useCallback(() => {
    past.current = [];
    future.current = [];
    redraw((count) => count + 1);
  }, []);

  /** How many steps can be undone, right now. */
  const count = useCallback(() => past.current.length, []);

  const undoLabel = past.current[past.current.length - 1]?.label;
  const redoLabel = future.current[0]?.label;

  return useMemo(
    () => ({ run, undo, redo, clear, count, undoLabel, redoLabel }),
    [run, undo, redo, clear, count, undoLabel, redoLabel],
  );
}

export type History = ReturnType<typeof useHistory>;
