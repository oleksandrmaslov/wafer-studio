// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  Keymap,
  PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { boardShape } from "../studio/geometry";
import { readIntent, writeIntent, type Catalog } from "../studio/model/intent";
import { bindingText } from "../studio/model/keymapFile";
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

  // Everything that is lower than the fingers belongs to a thumb, from the inside out.
  const bottom = Math.max(
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => at(2, c)?.cy ?? -Infinity),
  );
  const lefts = shape.map(({ cx }) => cx);
  const middle = (Math.min(...lefts) + Math.max(...lefts)) / 2;
  const thumbs = shape
    .map(({ cx, cy }, key) => ({ key, cx, cy, far: Math.abs(cx - middle) }))
    .filter(({ cy, key }) => !used.has(key) && cy > bottom + 20)
    .sort((left, right) => left.far - right.far);
  for (const side of ["left", "right"]) {
    thumbs
      .filter(({ cx }) => cx < middle === (side === "left"))
      .forEach(({ key }, index) => put(`${side} thumb ${index}`, key));
  }
  return places;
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

export interface Moved {
  keys: { layer: number; key: number; binding: string }[];
  /** Layers that the keyboard does not have yet. */
  newLayers: string[];
  /** Layers that are there and get another name. */
  renames: { layer: number; name: string }[];
  /** Layers it has no room for. */
  left: number;
}

/** What would have to change on a keyboard to be like this layout. */
export function moveTo(
  from: Opened,
  keymap: Keymap,
  physical: PhysicalLayout,
  grid: Grid,
): Moved {
  const ways = moves(from, physical, grid);
  const { layers } = from.keymap;
  const room = Math.min(
    layers.length,
    keymap.layers.length + keymap.availableLayers,
  );
  const names = layers.map(({ name }, index) =>
    (name || `Layer ${index + 1}`).slice(
      0,
      (keymap.maxLayerNameLength || 21) - 1,
    ),
  );
  const keys = layers.slice(0, room).flatMap(({ bindings }, layer) =>
    bindings.flatMap((binding, key) => {
      const target = ways.get(key);
      const kept = within(from.catalog, binding, room);
      if (target === undefined || !kept) return [];
      return [
        {
          layer,
          key: target,
          binding: bindingText(kept, from.catalog, layers),
        },
      ];
    }),
  );
  return {
    keys,
    newLayers: names.slice(keymap.layers.length, room),
    renames: names
      .slice(0, Math.min(room, keymap.layers.length))
      .map((name, layer) => ({ layer, name }))
      .filter(({ layer, name }) => keymap.layers[layer].name !== name),
    left: layers.length - room,
  };
}

/** A key that opens a layer without room keeps what a tap does. */
function within(
  catalog: Catalog,
  binding: Keymap["layers"][0]["bindings"][0],
  room: number,
) {
  const intent = readIntent(binding, catalog);
  if (intent.kind === "layer" && intent.layerId >= room) return undefined;
  if (
    intent.kind === "hold-tap" &&
    intent.hold.kind === "layer" &&
    intent.hold.layerId >= room
  ) {
    return writeIntent(
      { kind: "press", usage: intent.tap, mode: "normal" },
      catalog,
    );
  }
  return binding;
}
