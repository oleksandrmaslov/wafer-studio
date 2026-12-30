// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { writeIntent, type Catalog } from "./intent";
import {
  hasHidden,
  holdKeys,
  layerKeys,
  togetherOf,
  type LayerKey,
  type Opener,
  type OpenerContext,
} from "./openers";
import { isFor, type Hand, type Purpose } from "./purposes";
import type { Changes } from "./ready";

/*
 * Several layers that work together, which is how people with small keyboards
 * really do it. Half of them have five layers or more, one job each, and every
 * layer hangs on a thumb key with its own keys under the other hand.
 *
 * What is rare, like the keys for Bluetooth, needs no key of its own: two layer
 * keys held together open it.
 */
const JOBS = [
  "arrows",
  "numbers",
  "symbols",
  "functions",
  "computers",
] as const;
/** These may be a little further away. */
const RARE = new Set(["functions", "computers"]);

export interface Part {
  purpose: Purpose;
  /** A layer that already does this. */
  existing?: number;
  /**
   * The keyboard has keys for it, only not under the fingers. Four of five people
   * with a large keyboard build a layer for the arrows all the same.
   */
  isFar: boolean;
  /** Undefined: no key is left that could open it. */
  opener?: Opener;
  hand?: Hand;
  /** Its keys, without those that have to stay free to get here. */
  keys: Changes;
}

/** It is not there yet, and there is a way to it. */
export const isMissing = ({ existing, opener }: Part) =>
  existing === undefined && Boolean(opener);

export interface Plan {
  parts: Part[];
  /**
   * What to write once the layers are there. Layers that do not exist yet are
   * known by where they stand in `parts`: -1 is the first, -2 the second.
   */
  openersFor: (
    ids: ReadonlyMap<number, number>,
    layerIdAt: (index: number) => number | undefined,
  ) => Map<number, Changes>;
}

/** The layer in place `at` of the plan, as long as it has no index. */
const pending = (at: number) => -1 - at;

export function planLayers(
  context: OpenerContext,
  purposes: readonly Purpose[],
  /** Jobs that somebody left out. */
  without: ReadonlySet<string>,
): Plan {
  const { catalog, reading } = context;
  const free = holdKeys(context);
  /** Everything that a held key of the first layer opens, or will. */
  const held: LayerKey[] = layerKeys(context);

  const parts = JOBS.flatMap((id): Part[] => {
    const purpose = purposes.find((entry) => entry.id === id);
    if (!purpose || purpose.blocked) return [];
    const existing = reading.intents.findIndex(
      (intents, index) => index > 0 && isFor(id, intents, catalog),
    );
    return [
      {
        purpose,
        existing: existing < 0 ? undefined : existing,
        isFar: isFor(id, reading.intents[0] ?? [], catalog),
        keys: new Map(),
      },
    ];
  });

  const pairs: [LayerKey, LayerKey][] = [];
  const nextPair = (): Opener | undefined => {
    if (hasHidden(reading)) return undefined;
    for (let one = 0; one < held.length; one += 1) {
      for (let two = one + 1; two < held.length; two += 1) {
        const pair: [LayerKey, LayerKey] = [held[one], held[two]];
        const isTaken = pairs.some(
          ([left, right]) => left === pair[0] && right === pair[1],
        );
        if (isTaken || pair[0].position === pair[1].position) continue;
        pairs.push(pair);
        return togetherOf(...pair);
      }
    }
    return undefined;
  };

  parts.forEach((part, at) => {
    if (part.existing !== undefined || without.has(part.purpose.id)) return;
    const { id } = part.purpose;
    const thumbs = free.filter(({ isThumb }) => isThumb);
    // Arrows are under the right hand, so a left thumb opens them.
    const best =
      (id === "arrows"
        ? thumbs.find(({ hand }) => hand === "left")
        : undefined) ?? thumbs[0];
    const single = id === "computers" ? undefined : best;
    const opener =
      single ??
      (RARE.has(id) ? nextPair() : undefined) ??
      (id === "computers" ? best : undefined) ??
      free[0];
    if (!opener) return;
    if (free.includes(opener)) {
      free.splice(free.indexOf(opener), 1);
      held.push({
        layerIndex: pending(at),
        position: opener.keys[0].position,
        name: opener.name,
      });
    }
    part.opener = opener;
    part.hand =
      part.purpose.hands && opener.hand
        ? opener.hand === "left"
          ? "right"
          : "left"
        : undefined;
    part.keys = part.purpose.build(
      part.purpose.choices[0]?.id ?? "",
      part.hand,
    );
  });
  // Every key that opens something stays free on all of them, so that one layer
  // leads to the next and Space is still Space.
  const ways = parts.flatMap(({ opener }) => opener?.keys ?? []);
  parts.forEach(({ keys }) =>
    ways.forEach(({ position }) => keys.delete(position)),
  );

  return {
    parts,
    openersFor: (ids, layerIdAt) =>
      writeOpeners(context, parts, ids, layerIdAt, catalog),
  };
}

function writeOpeners(
  { reading }: OpenerContext,
  parts: Part[],
  ids: ReadonlyMap<number, number>,
  layerIdAt: (index: number) => number | undefined,
  catalog: Catalog,
) {
  const changes = new Map<number, Changes>();
  parts.forEach(({ opener }, at) => {
    const target = ids.get(at);
    if (target === undefined || !opener) return;
    for (const { layerIndex, position } of opener.keys) {
      const on =
        layerIndex < 0 ? ids.get(-1 - layerIndex) : layerIdAt(layerIndex);
      // The key does what it does on the first layer, and opens this one.
      const base = reading.intents[0]?.[position];
      if (on === undefined || !base) continue;
      const binding = writeIntent(opener.make(target, base), catalog);
      if (!binding) continue;
      changes.set(on, (changes.get(on) ?? new Map()).set(position, binding));
    }
  });
  return changes;
}
