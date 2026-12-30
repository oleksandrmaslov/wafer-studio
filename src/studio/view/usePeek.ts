// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useRef, type PointerEvent } from "react";

/**
 * Shows something on the board while the pointer is on it.
 *
 * A list that moves under a pointer at rest makes the browser say "enter" as
 * well, and then the board would show something nobody pointed at. So only a
 * pointer that really moves counts.
 */
export function usePeek<T>(onPeek: (what: T | undefined) => void) {
  const now = useRef<string>();
  return {
    at: (id: string, what: () => T) => (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || now.current === id) return;
      if (event.movementX === 0 && event.movementY === 0) return;
      now.current = id;
      onPeek(what());
    },
    leave: () => {
      now.current = undefined;
      onPeek(undefined);
    },
  };
}
