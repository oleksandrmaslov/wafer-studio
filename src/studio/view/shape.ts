// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { BoardShape, KeyShape } from "../geometry";

/** How far a cap stays inside its place, in 1/100 of a key. Same as in the CSS. */
const INSET = 3;
/** Between the two innermost thumb keys. */
const BETWEEN = 34;

/** The outermost points of the cap itself, turned as it lies. */
function reach(key: KeyShape) {
  const angle = (Math.abs(key.r) * Math.PI) / 180;
  const w = key.w - 2 * INSET;
  const h = key.h - 2 * INSET;
  // The corners are round, so a turned cap reaches a little less far.
  const cut = key.r === 0 ? 0 : 9 * (Math.cos(angle) + Math.sin(angle) - 1);
  const x = (w * Math.cos(angle) + h * Math.sin(angle)) / 2 - cut;
  const y = (w * Math.sin(angle) + h * Math.cos(angle)) / 2 - cut;
  return {
    left: key.cx - x,
    right: key.cx + x,
    top: key.cy - y,
    bottom: key.cy + y,
  };
}

/**
 * The keyboard as large as the canvas allows. The bounds are the caps, so the
 * outermost corner lies exactly on the margin. The halves of a split keyboard
 * have no fixed distance on a desk, and here they come as close as they can.
 */
export function fitShape({ keys }: BoardShape): BoardShape {
  const across = [...keys].sort((left, right) => left.cx - right.cx);
  let split: number | undefined;
  let widest = 0;
  across.slice(1).forEach((key, index) => {
    const gap = key.cx - across[index].cx;
    if (gap > widest) {
      widest = gap;
      split = (key.cx + across[index].cx) / 2;
    }
  });
  let moved = keys;
  if (split !== undefined && widest > 100) {
    const middle = split;
    const isLeft = (key: KeyShape) => key.cx < middle;
    const gap =
      Math.min(
        ...keys.filter((key) => !isLeft(key)).map((key) => reach(key).left),
      ) - Math.max(...keys.filter(isLeft).map((key) => reach(key).right));
    const closer = gap - BETWEEN;
    if (closer > 0) {
      moved = keys.map((key) =>
        isLeft(key) ? key : { ...key, x: key.x - closer, cx: key.cx - closer },
      );
    }
  }
  const all = moved.map(reach);
  const x = Math.min(...all.map(({ left }) => left));
  const y = Math.min(...all.map(({ top }) => top));
  return {
    keys: moved,
    bounds: {
      x,
      y,
      width: Math.max(...all.map(({ right }) => right)) - x,
      height: Math.max(...all.map(({ bottom }) => bottom)) - y,
    },
  };
}
