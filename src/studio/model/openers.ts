// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { PhysicalLayout } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { legendForUsage, type Computer } from "./computer";
import { holdOf, tapOf, withHold, type Catalog, type Intent } from "./intent";
import type { Hand, Purpose } from "./purposes";
import { resolve, type Reading } from "./reach";
import { readGrid } from "./ready";

/*
 * Ways into a layer. People who have built many layers use three of them:
 *
 * - A thumb key that keeps its tap. Space is still Space, and held it opens
 *   something. 83 of 100 layer keys are on a thumb.
 * - Two of these keys held together. That needs no key at all, and it works at
 *   once: on the layer of the first key, the second one opens the third layer.
 * - For what stays on, a key on another layer. It is out of the way there.
 */
export interface Opener {
  id: string;
  name: string;
  /** The hand that holds it, when it is only one. */
  hand?: Hand;
  /** A thumb can hold it while the fingers type. */
  isThumb?: boolean;
  /** Each of them opens it, on the layer where it is. */
  keys: { layerIndex: number; position: number }[];
  /** What such a key becomes. */
  make: (layerId: number, intent: Intent) => Intent;
}

export interface OpenerContext {
  reading: Reading;
  catalog: Catalog;
  computer: Computer;
  layout: PhysicalLayout;
  /** What each layer is called. */
  names: readonly string[];
}

/** Space, Enter, Backspace, Tab, Escape, Delete: tapped often, never held. */
const GOOD = [0x2c, 0x28, 0x2a, 0x2b, 0x29, 0x4c];
const MOST = 6;

const middleOf = ({ width, x }: PhysicalLayout["keys"][number]) =>
  x + width / 2;

/** Which hand has a key, and is it one for a thumb? */
export function handsOf(layout: PhysicalLayout, reading: Reading) {
  const { keys } = layout;
  const middle =
    (Math.min(...keys.map(({ x }) => x)) +
      Math.max(...keys.map(({ width, x }) => x + width))) /
    2;
  const low = (readGrid(reading, layout)?.[2] ?? [])
    .map((position) => (position === undefined ? undefined : keys[position]))
    .map((key) => (key ? key.y + key.height / 2 : -Infinity));
  const lowest = Math.max(...low, -Infinity);
  return (position: number): { hand: Hand; isThumb: boolean } => {
    const key = keys[position];
    return {
      hand: middleOf(key) < middle ? "left" : "right",
      isThumb: Number.isFinite(lowest) && key.y + key.height / 2 > lowest + 20,
    };
  };
}

/** Opens a layer and keeps what a tap does. */
export const holdFor = (layerId: number, intent: Intent): Intent =>
  intent.kind === "none" || intent.kind === "through"
    ? { kind: "layer", layerId, mode: "hold" }
    : withHold(intent, { kind: "layer", layerId });

const isFree = (intent: Intent | undefined) =>
  intent?.kind === "none" || intent?.kind === "through";

/** Keys of the first layer that can open one more and lose nothing by it. */
export function holdKeys({
  catalog,
  computer,
  layout,
  reading,
}: OpenerContext): Opener[] {
  const base = reading.intents[0] ?? [];
  const about = handsOf(layout, reading);
  const canHold = catalog.layerTaps.length > 0;
  const all = base
    .flatMap((intent, position): (Opener & { rank: number })[] => {
      const { hand, isThumb } = about(position);
      const key = {
        id: String(position),
        hand,
        isThumb,
        keys: [{ layerIndex: 0, position }],
        make: holdFor,
      };
      // A thumb first, whatever is on it. The little finger only as a way out.
      const far = isThumb ? 0 : 10;
      if (isFree(intent)) {
        return catalog.layer.hold === undefined
          ? []
          : [{ ...key, name: `Free key ${position + 1}`, rank: far + 1 }];
      }
      const tap = tapOf(intent);
      if (!canHold || tap === undefined) return [];
      const rank = tap >>> 16 === 7 ? GOOD.indexOf(tap & 0xffff) : -1;
      if (intent.kind !== "press" || intent.mode !== "normal" || rank < 0) {
        return [];
      }
      return [
        {
          ...key,
          name: legendForUsage(tap, computer).name,
          rank: far + 2 + rank,
        },
      ];
    })
    .sort((left, right) => left.rank - right.rank);
  // Many split keyboards have two Space keys.
  return all.map((key) =>
    all.some(({ id, name }) => id !== key.id && name === key.name)
      ? { ...key, name: `${key.hand} ${key.name}` }
      : key,
  );
}

/** A key of the first layer that opens a layer while it is held. */
export interface LayerKey {
  layerIndex: number;
  position: number;
  name: string;
}

export const togetherId = (one: LayerKey, two: LayerKey) =>
  `both:${one.position}:${two.position}`;

/** Two layer keys as one more way in. */
export function togetherOf(one: LayerKey, two: LayerKey): Opener {
  return {
    id: togetherId(one, two),
    name: `${one.name} and ${two.name} together`,
    keys: [
      { layerIndex: one.layerIndex, position: two.position },
      { layerIndex: two.layerIndex, position: one.position },
    ],
    make: holdFor,
  };
}

/** The layers that one held key opens, and that key. */
export function layerKeys({
  computer,
  names,
  reading,
}: OpenerContext): LayerKey[] {
  return reading.paths.flatMap((path, layerIndex) => {
    const [step] = path ?? [];
    if (path?.length !== 1 || step.mode !== "hold" || step.layerIndex !== 0) {
      return [];
    }
    const tap = tapOf(reading.intents[0][step.position]);
    return [
      {
        layerIndex,
        position: step.position,
        name:
          tap === undefined
            ? // It has nothing on it but the layer. "Lower Layer" is "Lower".
              names[layerIndex].replace(/ layer$/i, "")
            : legendForUsage(tap, computer).name,
      },
    ];
  });
}

/**
 * A layer that is full and that no key opens is mostly one that the firmware opens
 * with two others. ZMK does not say so. Then two keys together are not free.
 */
export const hasHidden = ({ intents, paths }: Reading): boolean =>
  intents.some((keys, index) => !paths[index] && !keys.every(isFree));

/** Pairs of layer keys that do not open anything together yet. */
function pairs(context: OpenerContext): Opener[] {
  const { layout, reading } = context;
  if (hasHidden(reading)) return [];
  const about = handsOf(layout, reading);
  const all = layerKeys(context);
  /** On one layer the key of the other has nothing of its own to do. */
  const canTake = (on: LayerKey, key: LayerKey) => {
    const intent = reading.intents[on.layerIndex]?.[key.position];
    if (isFree(intent)) return true;
    const hold = intent && holdOf(intent);
    const base = holdOf(reading.intents[0][key.position]);
    return (
      hold?.kind === "layer" &&
      base?.kind === "layer" &&
      hold.layerId === base.layerId
    );
  };
  return all
    .flatMap((one, at) =>
      all.slice(at + 1).flatMap((two) => {
        if (one.position === two.position) return [];
        if (!canTake(one, two) || !canTake(two, one)) return [];
        const [left, right] = [about(one.position), about(two.position)];
        const rank =
          Number(left.hand === right.hand) * 2 +
          Number(!left.isThumb) +
          Number(!right.isThumb);
        return [{ opener: togetherOf(one, two), rank }];
      }),
    )
    .sort((left, right) => left.rank - right.rank)
    .slice(0, 2)
    .map(({ opener }) => opener);
}

/** What stays on is switched from another layer, where the key is out of the way. */
function switches(context: OpenerContext): Opener[] {
  const { catalog, computer, layout, reading } = context;
  if (catalog.layer.toggle === undefined) return [];
  const grid = readGrid(reading, layout);
  const make = (layerId: number): Intent => ({
    kind: "layer",
    layerId,
    mode: "toggle",
  });
  const free = (reading.intents[0] ?? []).flatMap((intent, position) =>
    isFree(intent)
      ? [
          {
            id: String(position),
            name: `Free key ${position + 1}`,
            keys: [{ layerIndex: 0, position }],
            make,
          },
        ]
      : [],
  );
  // The upper corners first: on most layers nothing is there.
  const corners = [
    [0, 0],
    [0, 9],
    [0, 4],
    [2, 0],
    [2, 9],
  ].flatMap(([row, column]) => grid?.[row]?.[column] ?? []);
  const away = layerKeys(context).flatMap((key) => {
    const position = corners.find((corner) =>
      isFree(reading.intents[key.layerIndex]?.[corner]),
    );
    if (position === undefined) return [];
    const tap = tapOf(resolve(reading, 0, position).intent);
    const name =
      tap === undefined
        ? `Key ${position + 1}`
        : legendForUsage(tap, computer).name;
    return [
      {
        id: `on:${key.layerIndex}:${position}`,
        name: `${key.name}, then ${name}`,
        keys: [{ layerIndex: key.layerIndex, position }],
        make,
      },
    ];
  });
  return [...free, ...away];
}

/** Ways into one more layer, the best first. */
export function openersFor(
  context: OpenerContext,
  opens: Purpose["opens"],
): Opener[] {
  if (opens === "toggle") return switches(context).slice(0, MOST - 1);
  const together = pairs(context);
  return [...holdKeys(context).slice(0, MOST - together.length), ...together];
}
