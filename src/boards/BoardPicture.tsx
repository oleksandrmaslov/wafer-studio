// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { PhysicalLayout } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { useMemo } from "react";
import { drawBoard } from ".";

/**
 * A keyboard as small as you like: its keys in the colour of the text, nothing
 * else. It fits the box it is given. A screen reader does not hear of it, the
 * name belongs next to it. With `marks`, the other keys step back.
 */
export function BoardPicture({
  keys,
  className,
  marks,
}: {
  keys: PhysicalLayout["keys"];
  className?: string;
  marks?: ReadonlySet<number>;
}) {
  const { quiet, path, box } = useMemo(() => {
    const drawing = drawBoard(keys);
    const pathOf = (isMarked: boolean) =>
      drawing.keys
        .filter((_, index) => (marks?.has(index) ?? true) === isMarked)
        .map((key) => key.path)
        .join("");
    return { path: pathOf(true), quiet: pathOf(false), box: drawing.box };
  }, [keys, marks]);
  return (
    <svg
      className={className}
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      fill="currentColor"
      overflow="visible"
      aria-hidden="true"
    >
      {quiet && <path d={quiet} opacity={0.16} />}
      <path d={path} />
    </svg>
  );
}
