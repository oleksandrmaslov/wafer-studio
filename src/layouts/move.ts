// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { PhysicalLayout } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { boardShape } from "../studio/geometry";
import type { Grid } from "../studio/model/ready";
import type { Opened } from ".";

/*
 * A layout on another keyboard. Two keyboards have the same places where the fingers
 * are at home: three rows of five for each hand, a column next to the little finger, a
 * row of numbers above, and a few keys for the thumb. A key goes to the place with the
 * same name. What has no such place stays behind.
 */
export function placesOf(
  { keys }: Pick<PhysicalLayout, "keys">,
  grid: Grid,
): Map<string, number> {
  const shape = boardShape({ name: "", keys }).keys;
  const places = new Map<string, number>();
  const used = new Set<number>();
  const put = (name: string, key: number | undefined) => {
    if (key === undefined || used.has(key) || places.has(name)) return;
    places.set(name, key);
    used.add(key);
  };
  grid.forEach((row, r) => row.forEach((key, c) => put(`${r} ${c}`, key)));

  const at = (r: number, c: number) => {
    const key = grid[r]?.[c];
    return key === undefined ? undefined : shape[key];
  };
  /** The free key nearest to a point, if there is one right there. */
  const near = (x: number, y: number) => {
    let best: number | undefined;
    let least = 62;
    shape.forEach(({ cx, cy }, key) => {
      const far = Math.hypot(cx - x, cy - y);
      if (used.has(key) || far >= least) return;
      least = far;
      best = key;
    });
    return best;
  };
  // Next to the little finger, on the line that its two neighbours make.
  for (const [side, c, next] of [
    ["left", 0, 1],
    ["right", 9, 8],
  ] as const) {
    for (const r of [0, 1, 2]) {
      const [edge, inner] = [at(r, c), at(r, next)];
      if (!edge || !inner) continue;
      const step = Math.sign(edge.cx - inner.cx) * 100;
      put(`${side} ${r}`, near(edge.cx + step, edge.cy));
    }
  }
  for (let c = 0; c < 10; c += 1) {
    const [top, under] = [at(0, c), at(1, c)];
    if (!top || !under) continue;
    put(`number ${c}`, near(top.cx * 2 - under.cx, top.cy - 100));
  }

  thumbsOf({ keys }, grid).forEach((thumbs, side) =>
    thumbs
      .filter((key) => !used.has(key))
      .forEach((key, index) =>
        put(`${side ? "right" : "left"} thumb ${index}`, key),
      ),
  );
  return places;
}

/**
 * Everything that is lower than the fingers belongs to a thumb. For the left and the
 * right one, from the inside out.
 */
export function thumbsOf(
  { keys }: Pick<PhysicalLayout, "keys">,
  grid: Grid,
): [left: number[], right: number[]] {
  const shape = boardShape({ name: "", keys }).keys;
  const bottom = Math.max(
    ...(grid[2] ?? []).map((key) =>
      key === undefined ? -Infinity : shape[key].cy,
    ),
  );
  const xs = shape.map(({ cx }) => cx);
  const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
  const thumbs = shape
    .map(({ cx, cy }, key) => ({ key, cx, cy, far: Math.abs(cx - middle) }))
    .filter(({ cy }) => cy > bottom + 20)
    .sort((left, right) => left.far - right.far);
  const side = (isLeft: boolean) =>
    thumbs.filter(({ cx }) => cx < middle === isLeft).map(({ key }) => key);
  return [side(true), side(false)];
}

/**
 * The thirty places, also where the own layout has something else than the letters it
 * was found by.
 */
export function wholeGrid(
  { keys }: Pick<PhysicalLayout, "keys">,
  grid: Grid,
): Grid {
  const shape = boardShape({ name: "", keys }).keys;
  const used = new Set(grid.flat().filter((key) => key !== undefined));
  const at = (r: number, c: number) => {
    const key = grid[r]?.[c];
    return key === undefined ? undefined : shape[key];
  };
  return [0, 1, 2].map((r) =>
    Array.from({ length: 10 }, (_, c) => {
      const there = grid[r]?.[c];
      if (there !== undefined) return there;
      // One step on from two others in the same row or the same column.
      const guesses = [
        [at(r, c - 1), at(r, c - 2)],
        [at(r, c + 1), at(r, c + 2)],
        [at(r - 1, c), at(r - 2, c)],
        [at(r + 1, c), at(r + 2, c)],
      ].flatMap(([near, next]) =>
        near && next
          ? [{ x: near.cx * 2 - next.cx, y: near.cy * 2 - next.cy }]
          : [],
      );
      const above = [at(r - 1, c), at(r + 1, c)];
      if (above[0] && above[1]) {
        guesses.unshift({
          x: (above[0].cx + above[1].cx) / 2,
          y: (above[0].cy + above[1].cy) / 2,
        });
      }
      for (const { x, y } of guesses) {
        const key = shape.findIndex(
          ({ cx, cy }, index) =>
            !used.has(index) && Math.hypot(cx - x, cy - y) < 55,
        );
        if (key < 0) continue;
        used.add(key);
        return key;
      }
      return undefined;
    }),
  );
}

/** For each key of the first keyboard, the one on the second. */
export function moves(from: Opened, to: PhysicalLayout, grid: Grid) {
  const isSame =
    from.physical.keys.length === to.keys.length &&
    from.physical.keys.every(({ x, y }, index) => {
      const other = to.keys[index];
      return Math.hypot(x - other.x, y - other.y) < 5;
    });
  if (isSame) return new Map(to.keys.map((_, key) => [key, key]));
  const there = placesOf(to, grid);
  return new Map(
    [...placesOf(from.physical, from.grid)].flatMap(([name, key]) => {
      const target = there.get(name);
      return target === undefined ? [] : [[key, target] as const];
    }),
  );
}
