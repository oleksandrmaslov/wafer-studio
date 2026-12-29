// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { PhysicalLayout } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { useMemo } from "react";
import { drawBoard } from ".";

/**
 * A keyboard as small as you like: its keys in the colour of the text, nothing
 * else. It fits the box it is given. A screen reader does not hear of it, the
 * name belongs next to it.
 */
export function BoardPicture({
  keys,
  className,
}: {
  keys: PhysicalLayout["keys"];
  className?: string;
}) {
  const { path, box } = useMemo(() => {
    const drawing = drawBoard(keys);
    return {
      path: drawing.keys.map((key) => key.path).join(""),
      box: drawing.box,
    };
  }, [keys]);
  return (
    <svg
      className={className}
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      fill="currentColor"
      overflow="visible"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}
