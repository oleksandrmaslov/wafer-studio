// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { PhysicalLayout } from "@zmkfirmware/zmk-studio-ts-client/keymap";

export interface KeyShape {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees. */
  r: number;
  /** Rotation origin, relative to the key's own corner. */
  ox: number;
  oy: number;
  /** Centre after rotation. */
  cx: number;
  cy: number;
}

export interface BoardShape {
  keys: KeyShape[];
  bounds: { x: number; y: number; width: number; height: number };
}

export function boardShape(layout: PhysicalLayout): BoardShape {
  const keys = layout.keys.map((key): KeyShape => {
    const r = (key.r || 0) / 100;
    // An origin of 0 is a real origin, so only a missing one falls back.
    const ox = (key.rx ?? key.x) - key.x;
    const oy = (key.ry ?? key.y) - key.y;
    const angle = (r * Math.PI) / 180;
    const dx = key.width / 2 - ox;
    const dy = key.height / 2 - oy;
    return {
      x: key.x,
      y: key.y,
      w: key.width,
      h: key.height,
      r,
      ox,
      oy,
      cx: key.x + ox + dx * Math.cos(angle) - dy * Math.sin(angle),
      cy: key.y + oy + dx * Math.sin(angle) + dy * Math.cos(angle),
    };
  });

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const key of keys) {
    const angle = (Math.abs(key.r) * Math.PI) / 180;
    const w = (key.w * Math.cos(angle) + key.h * Math.sin(angle)) / 2;
    const h = (key.w * Math.sin(angle) + key.h * Math.cos(angle)) / 2;
    left = Math.min(left, key.cx - w);
    right = Math.max(right, key.cx + w);
    top = Math.min(top, key.cy - h);
    bottom = Math.max(bottom, key.cy + h);
  }
  // Room for the ring around a key and for its shadow.
  const pad = 10;
  return {
    keys,
    bounds: {
      x: left - pad,
      y: top - pad,
      width: right - left + 2 * pad,
      height: bottom - top + 2 * pad,
    },
  };
}

/** The key that lies in a direction, for moving around with the arrow keys. */
export function neighbour(
  shape: BoardShape,
  from: number,
  dx: number,
  dy: number,
): number | undefined {
  const start = shape.keys[from];
  if (!start) return undefined;
  let best: number | undefined;
  let bestCost = Infinity;
  shape.keys.forEach((key, index) => {
    if (index === from) return;
    const along = (key.cx - start.cx) * dx + (key.cy - start.cy) * dy;
    const across =
      Math.abs((key.cx - start.cx) * dy) + Math.abs((key.cy - start.cy) * dx);
    if (along < 20) return;
    const cost = along + across * 2.4;
    if (cost < bestCost) {
      bestCost = cost;
      best = index;
    }
  });
  return best;
}
