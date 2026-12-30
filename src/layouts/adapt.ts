// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { PhysicalLayout } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  getHidImplicitModifierMask,
  withHidImplicitModifiers,
} from "../behaviors/actionCatalog";
import {
  isModifierUsage,
  kb,
  legendForUsage,
  type Computer,
} from "../studio/model/computer";
import {
  holdOf,
  readIntent,
  tapOf,
  withHold,
  type Hold,
  type Intent,
} from "../studio/model/intent";
import type { Grid } from "../studio/model/ready";
import { moves, thumbsOf, wholeGrid } from "./move";
import type { Opened } from ".";

/*
 * Somebody's layout on a keyboard with other keys.
 *
 * What both keyboards have goes to the same finger, see move.ts. For the rest there are
 * rules, and they do what people do by hand who have moved to a smaller keyboard:
 *
 *   shortcuts of a Mac          become those of Windows and Linux, and back
 *   thumbs                      with fewer keys get what is needed most
 *   a letter                    takes the place of a sign
 *   Space, Enter and the like   go under a thumb key that only opens a layer
 *   a layer without its key     is held on a thumb key that keeps its tap
 *   one that two others open    is opened by their two keys held together
 *   Shift, Ctrl, Alt, Super     are held on the home row
 *   the row of numbers          goes to a free row of a layer
 *   everything else             goes to a free key, as near as it was, or onto a layer
 *                               of its own when the keyboard has room for one
 *
 * What the layout has somewhere else too is not missed. What is left has a name.
 */

export interface Spot {
  layer: number;
  key: number;
}

export interface Rule {
  id: string;
  /** What it is about. */
  what: Intent[];
  /** Where it went, in words. */
  where: string;
  /** On their keyboard, with the number of their layer. */
  from: Spot[];
  /** In the result. */
  to: Spot[];
  /** Somebody said no to it. */
  isOff: boolean;
}

export interface AdaptedKey {
  intent: Intent;
  /** The key it was on, when it has the same place here. */
  from?: number;
  rule?: string;
}

export interface AdaptedLayer {
  /**
   * Which of theirs, and the number in every key that opens it. The first layer has
   * none when the own one stays.
   */
  of?: number;
  name: string;
  /** For the one that is made: the key that opens it, in words. */
  where?: string;
  /** Only what changes. */
  keys: Map<number, AdaptedKey>;
}

export interface Lost extends Spot {
  intent: Intent;
  /** There is no such key, or this firmware does not know how. */
  why: "place" | "firmware";
}

export interface Adapted {
  /** The first layer is always the one of the keyboard, changed or not. */
  layers: AdaptedLayer[];
  rules: Rule[];
  lost: Lost[];
}

export interface Target {
  physical: PhysicalLayout;
  grid: Grid;
  computer: Computer;
  /** What is on the first layer now. It stays where theirs has nothing. */
  base: readonly Intent[];
  /** How many layers it can have with these. */
  room: number;
  /** No for what this firmware cannot do. */
  can: (intent: Intent) => boolean;
}

/** A layer for what has no place anywhere else. */
export const MORE = 99;
/** Fewer keys than this are not worth a layer. */
const ENOUGH = 4;

/** Which finger holds what: the strong ones what is held most. */
const HOME = [
  { mod: 1, column: 3 },
  { mod: 0, column: 2 },
  { mod: 2, column: 1 },
  { mod: 3, column: 0 },
];
/** Space, Enter, Backspace, Tab, Escape, Delete: nothing works without them. */
const NEEDED = [0x2c, 0x28, 0x2a, 0x2b, 0x29, 0x4c].map(kb);
/** Comma and full stop. A letter takes the place of another sign first. */
const COMMON = [0x36, 0x37].map(kb);
const isLetter = (usage: number | undefined) =>
  usage !== undefined && usage >= kb(0x04) && usage <= kb(0x1d);
const letterIn = (intent: Intent | undefined) =>
  isLetter(intent && tapOf(intent));
const DIGITS = Array.from({ length: 10 }, (_, digit) => kb(0x1e + digit));
/** C, V, X: whoever has them on keys has them for one system. */
const EDITING = [0x06, 0x19, 0x1b];
/** The letters with a shortcut that is the same on all systems: A B C F I N O P R S T U V W X Z. */
const SHARED = [4, 5, 6, 9, 12, 17, 18, 19, 21, 22, 23, 24, 25, 26, 27, 29];
const CTRL = 0x11;
const SUPER = 0x88;

const press = (usage: number): Intent => ({
  kind: "press",
  usage,
  mode: "normal",
});
const isFree = (intent: Intent | undefined) =>
  !intent || intent.kind === "none" || intent.kind === "through";
/** Shift, whichever of the two. */
const modOf = (usage: number | undefined) =>
  usage !== undefined &&
  isModifierUsage(usage) &&
  getHidImplicitModifierMask(usage) === 0
    ? (usage & 0xff) % 4
    : undefined;
const layerOf = (intent: Intent | undefined) => {
  if (intent?.kind === "layer") return intent.layerId;
  return intent?.kind === "hold-tap" && intent.hold.kind === "layer"
    ? intent.hold.layerId
    : undefined;
};
const modsOf = (intent: Intent) => {
  const hold = holdOf(intent);
  return [
    modOf(tapOf(intent)),
    hold?.kind === "modifier" ? modOf(hold.usage) : undefined,
  ].filter((mod) => mod !== undefined);
};
/** Everything that somebody would miss without this key. */
const partsOf = (intent: Intent): string[] => {
  if (isFree(intent)) return [];
  if (intent.kind === "action") return [JSON.stringify(intent)];
  const tap = tapOf(intent);
  const layer = layerOf(intent);
  return [
    ...modsOf(intent).map((mod) => `mod ${mod}`),
    ...(tap !== undefined && modOf(tap) === undefined ? [`tap ${tap}`] : []),
    ...(layer === undefined ? [] : [`layer ${layer}`]),
  ];
};

/** Where the keys of a keyboard lie, for whoever looks for one near another. */
function mapOf(physical: PhysicalLayout, grid: Grid) {
  const shape = physical.keys.map(({ height, width, x, y }) => ({
    x: x + width / 2,
    y: y + height / 2,
  }));
  const xs = shape.map(({ x }) => x);
  const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
  const rows = grid.map((row) =>
    row.flatMap((key) => (key === undefined ? [] : [shape[key].y])),
  );
  /** Of the three rows, the one next to it. */
  const rowOf = (key: number) => {
    const far = rows.map((row) =>
      Math.min(...row.map((y) => Math.abs(y - shape[key].y)), Infinity),
    );
    return far.indexOf(Math.min(...far));
  };
  return {
    isLeft: (key: number) => shape[key].x < middle,
    rowOf,
    thumbs: thumbsOf(physical, grid),
  };
}

/** How much a thumb would miss it. */
function worth(intent: Intent | undefined): number {
  if (!intent || isFree(intent)) return 0;
  const tap = tapOf(intent);
  const need = tap === undefined ? -1 : NEEDED.indexOf(tap);
  return (
    (need < 0 ? 0 : 10 - need) +
    (layerOf(intent) === undefined ? 0 : 8) +
    (modsOf(intent).length > 0 ? 5 : 0) +
    1
  );
}

export function adapt(
  from: Opened,
  to: Target,
  /** Which of their layers. */
  wanted: ReadonlySet<number>,
  /** Rules that somebody has said no to. */
  off: ReadonlySet<string> = new Set(),
): Adapted {
  const { computer } = to;
  const grid = wholeGrid(to.physical, to.grid);
  const ways = moves(from, to.physical, grid);
  const there = mapOf(from.physical, from.grid);
  const here = mapOf(to.physical, grid);
  const nameOf = (layer: number) =>
    layer === MORE
      ? "More"
      : from.keymap.layers[layer].name || `Layer ${layer}`;
  const say = (usage: number) => legendForUsage(usage, computer).name;

  const rules: Rule[] = [];
  const apply = (rule: Omit<Rule, "isOff">, act: () => void) => {
    const isOff = off.has(rule.id);
    rules.push({ ...rule, isOff });
    if (!isOff) act();
  };

  // ---- Their layers, as far as they are wanted -----------------------------------------

  const read = from.keymap.layers.map(({ bindings }) =>
    bindings.map((binding) => readIntent(binding, from.catalog)),
  );
  const shortcuts = shortcutsFor(read, computer);
  if (shortcuts && !off.has("system")) {
    read.forEach((layer) =>
      layer.forEach((intent, key) => {
        layer[key] = shortcuts.change(intent);
      }),
    );
  }
  /** A layer that is not taken cannot be opened. What a tap does stays. */
  const theirs = read.map((layer) =>
    layer.map((intent): Intent => {
      const target = layerOf(intent);
      if (target === undefined || wanted.has(target)) return intent;
      return intent.kind === "layer"
        ? { kind: "through" }
        : withHold(intent, undefined);
    }),
  );
  /** The same thing in a way that this firmware knows. */
  const possible = (intent: Intent): Intent | undefined => {
    if (isFree(intent) || to.can(intent)) return intent;
    const tap = tapOf(intent);
    return tap !== undefined && to.can(press(tap)) ? press(tap) : undefined;
  };

  // With fewer keys for a thumb it is not the place that counts but what is on them.
  if (wanted.has(0)) {
    there.thumbs.forEach((keys, side) => {
      const mine = here.thumbs[side];
      if (keys.length <= mine.length) return;
      keys.forEach((key) => ways.delete(key));
      [...keys]
        .sort((left, right) => worth(theirs[0][right]) - worth(theirs[0][left]))
        .slice(0, mine.length)
        .sort((left, right) => keys.indexOf(left) - keys.indexOf(right))
        .forEach((key, index) => ways.set(key, mine[index]));
    });
  }

  const layers: AdaptedLayer[] = [
    { of: wanted.has(0) ? 0 : undefined, name: nameOf(0), keys: new Map() },
    ...[...wanted]
      .filter((of) => of > 0)
      .sort((left, right) => left - right)
      .map((of) => ({ of, name: nameOf(of), keys: new Map() })),
  ];
  /** Without a place of their own here. */
  const homeless: (Spot & { intent: Intent })[] = [];
  for (const { keys, of } of layers) {
    if (of === undefined) continue;
    theirs[of].forEach((intent, key) => {
      const target = ways.get(key);
      if (target === undefined) {
        if (!isFree(intent)) homeless.push({ layer: of, key, intent });
        return;
      }
      keys.set(target, {
        intent: possible(intent) ?? { kind: "through" },
        from: key,
      });
    });
  }
  // The own layers are gone with the first one, and so are the keys that open them.
  if (wanted.has(0)) {
    to.base.forEach((intent, key) => {
      if (layers[0].keys.has(key) || layerOf(intent) === undefined) return;
      const tap = tapOf(intent);
      layers[0].keys.set(key, {
        intent: tap === undefined ? { kind: "through" } : press(tap),
      });
    });
  }
  if (shortcuts) {
    rules.push({
      id: "system",
      what: shortcuts.what,
      where: shortcuts.where,
      from: [],
      to: layers.flatMap(({ keys, of }, layer) =>
        [...keys].flatMap(([key, { from: was }]) =>
          of !== undefined &&
          was !== undefined &&
          shortcuts.keys.has(`${of}:${was}`)
            ? [{ layer, key }]
            : [],
        ),
      ),
      isOff: off.has("system"),
    });
  }

  // ---- What there is by now --------------------------------------------------------------

  const now = (layer: number, key: number): Intent | undefined =>
    layers[layer].keys.get(key)?.intent ??
    (layer === 0 ? to.base[key] : undefined);
  let known: Set<string> | undefined;
  const put = (layer: number, key: number, intent: Intent, rule: string) => {
    known = undefined;
    layers[layer].keys.set(key, {
      intent,
      from: layers[layer].keys.get(key)?.from,
      rule,
    });
  };
  const has = () => {
    if (known) return known;
    const parts = new Set<string>();
    layers.forEach(({ keys }) =>
      keys.forEach(({ intent }) =>
        partsOf(intent).forEach((part) => parts.add(part)),
      ),
    );
    // What stays on the own first layer is there too, but its layers are other ones.
    to.base.forEach((intent, key) => {
      if (layers[0].keys.has(key)) return;
      partsOf(intent)
        .filter((part) => !part.startsWith("layer"))
        .forEach((part) => parts.add(part));
    });
    known = parts;
    return parts;
  };
  const misses = (intent: Intent) =>
    partsOf(intent).filter((part) => !has().has(part));
  /** The key by what is on it. Many keyboards have two Space keys. */
  const sayKey = (key: number) => {
    const intent = now(0, key);
    const tap = intent && tapOf(intent);
    if (tap === undefined) return `key ${key + 1}`;
    const isTwice = to.physical.keys.some((_, other) => {
      const same = other === key ? undefined : now(0, other);
      return same && tapOf(same) === tap;
    });
    if (!isTwice) return say(tap);
    return `the ${here.isLeft(key) ? "left" : "right"} ${say(tap)}`;
  };
  /** Keys for a thumb, those of the same hand first. */
  const thumbsNear = (key: number) => {
    const [left, right] = here.thumbs;
    return there.isLeft(key) ? [...left, ...right] : [...right, ...left];
  };

  /** Makes room on the first layer. What was there needs another place. */
  const moveOut = (key: number) => {
    const before = layers[0].keys.get(key);
    layers[0].keys.delete(key);
    known = undefined;
    if (before?.from === undefined || isFree(before.intent)) return;
    homeless.push({ layer: 0, key: before.from, intent: before.intent });
  };

  // ---- Letters ---------------------------------------------------------------------------

  if (layers[0].of === 0) {
    const letters = homeless.filter(
      ({ intent, layer }) =>
        layer === 0 && letterIn(intent) && misses(intent).length > 0,
    );
    const moved: { was: (typeof homeless)[number]; key: number }[] = [];
    for (const was of letters) {
      const isLeft = there.isLeft(was.key);
      const [spot] = grid
        .flatMap((row, r) =>
          row.flatMap((key, column) =>
            key === undefined ||
            letterIn(now(0, key)) ||
            moved.some((it) => it.key === key)
              ? []
              : [
                  {
                    key,
                    far:
                      Math.abs(r - there.rowOf(was.key)) +
                      (isLeft ? column : 9 - column) +
                      (COMMON.includes(tapOf(now(0, key) ?? was.intent) ?? 0)
                        ? 5
                        : 0),
                  },
                ],
          ),
        )
        .sort((left, right) => left.far - right.far);
      if (spot) moved.push({ was, key: spot.key });
    }
    if (moved.length > 0) {
      const instead = moved.map(({ key }) => sayKey(key));
      apply(
        {
          id: "letters",
          what: moved.map(({ was }) => was.intent),
          where: `The place of ${instead.join(", ")}`,
          from: moved.map(({ was }) => was),
          to: moved.map(({ key }) => ({ layer: 0, key })),
        },
        () =>
          moved.forEach(({ key, was }) => {
            moveOut(key);
            put(0, key, possible(was.intent) ?? was.intent, "letters");
          }),
      );
    }
  }

  // ---- Space and the like ------------------------------------------------------------------

  if (layers[0].of === 0) {
    for (const usage of NEEDED) {
      const was = homeless.find(
        ({ intent, layer }) => layer === 0 && tapOf(intent) === usage,
      );
      if (!was || !misses(press(usage)).length) continue;
      const near = thumbsNear(was.key);
      const bare = near.find((thumb) => {
        const intent = now(0, thumb);
        return (
          intent?.kind === "layer" &&
          intent.mode === "hold" &&
          to.can(withHold(press(usage), holdOf(intent)))
        );
      });
      const free = near.find((thumb) => isFree(now(0, thumb)));
      // Or a key that a thumb can do without.
      const small = near.find((thumb) => worth(now(0, thumb)) === 1);
      const key = free ?? bare ?? small;
      if (key === undefined) continue;
      const hold = holdOf(now(0, key) ?? { kind: "none" });
      const id = `tap ${usage}`;
      apply(
        {
          id,
          what: [key === bare ? press(usage) : was.intent],
          where:
            hold?.kind === "layer"
              ? `Tap the key for ${nameOf(hold.layerId)}`
              : key === free
                ? "A free thumb key"
                : `The place of ${sayKey(key)}`,
          from: [was],
          to: [{ layer: 0, key }],
        },
        () => {
          if (key === bare) {
            put(0, key, withHold(press(usage), hold), id);
            return;
          }
          moveOut(key);
          put(0, key, possible(was.intent) ?? press(usage), id);
        },
      );
    }
  }

  // ---- Layers without a key ---------------------------------------------------------------------

  for (const { of } of layers) {
    if (!of) continue;
    const hold: Hold = { kind: "layer", layerId: of };
    if (!misses({ kind: "layer", layerId: of, mode: "hold" }).length) continue;
    // Where it was opened at home. Without such a key it was a combo or two layers.
    const was = read
      .flatMap((layer, index) =>
        layer.map((intent, key) => ({ intent, key, layer: index })),
      )
      .find(({ intent }) => layerOf(intent) === of);
    // One that switches to it stays such a key, see below.
    if (!was || (was.intent.kind === "layer" && was.intent.mode !== "hold")) {
      continue;
    }
    const key = thumbsNear(was.key).find((thumb) => {
      const intent = now(0, thumb);
      if (isFree(intent)) return true;
      return (
        intent?.kind === "press" &&
        intent.mode === "normal" &&
        !isModifierUsage(intent.usage) &&
        to.can(withHold(intent, hold))
      );
    });
    if (key === undefined) continue;
    const intent = now(0, key);
    const id = `layer ${of}`;
    apply(
      {
        id,
        what: [{ kind: "layer", layerId: of, mode: "hold" }],
        where: isFree(intent) ? "A free thumb key" : `Hold ${sayKey(key)}`,
        from: [{ layer: was.layer, key: was.key }],
        to: [{ layer: 0, key }],
      },
      () =>
        put(
          0,
          key,
          !intent || isFree(intent)
            ? { kind: "layer", layerId: of, mode: "hold" }
            : withHold(intent, hold),
          id,
        ),
    );
  }

  /** The keys of the first layer that open one while they are held. */
  const holders = () =>
    [...layers[0].keys].flatMap(([key, { intent }]) => {
      const hold = holdOf(intent);
      return hold?.kind === "layer" ? [{ key, of: hold.layerId }] : [];
    });
  for (const [index, { of }] of layers.entries()) {
    if (!of) continue;
    const isOpen = !misses({ kind: "layer", layerId: of, mode: "hold" }).length;
    const isTheirs = read.flat().some((intent) => layerOf(intent) === of);
    // Their firmware opens it with two others. Which ones, a keymap says elsewhere.
    if (isOpen || isTheirs) continue;
    const [one, two] = holders().filter(({ of: other }) => other < of);
    if (!one || !two || one.of === two.of) continue;
    const spots = [
      { on: one, key: two.key },
      { on: two, key: one.key },
    ].map(({ key, on }) => ({
      layer: layers.findIndex((layer) => layer.of === on.of),
      key,
    }));
    const canTake = ({ key, layer }: Spot) => {
      const intent = now(layer, key);
      return isFree(intent) || layerOf(intent) !== undefined;
    };
    if (!spots.every(canTake) || index === 0) continue;
    const id = `both ${of}`;
    const open: Intent = { kind: "layer", layerId: of, mode: "hold" };
    apply(
      {
        id,
        what: [open],
        where: `Hold ${sayKey(one.key)} and ${sayKey(two.key)}`,
        from: [],
        to: spots,
      },
      () => spots.forEach(({ key, layer }) => put(layer, key, open, id)),
    );
  }

  // ---- Shift and the others -------------------------------------------------------------------------

  if (layers[0].of === 0) {
    for (const { column, mod } of HOME) {
      const was = homeless.filter(
        ({ intent, layer }) => layer === 0 && modsOf(intent).includes(mod),
      );
      if (was.length === 0 || has().has(`mod ${mod}`)) continue;
      const spots = [column, 9 - column].flatMap((at) => {
        const key = grid[1]?.[at];
        const intent = key === undefined ? undefined : now(0, key);
        if (key === undefined || intent?.kind !== "press") return [];
        const next = withHold(intent, {
          kind: "modifier",
          usage: kb(0xe0 + mod + (at > 4 ? 4 : 0)),
        });
        return to.can(next) ? [{ key, next }] : [];
      });
      if (spots.length === 0) continue;
      const id = `mod ${mod}`;
      apply(
        {
          id,
          what: [press(kb(0xe0 + mod))],
          where: `Hold ${spots.map(({ key }) => sayKey(key)).join(" or ")}`,
          from: was,
          to: spots.map(({ key }) => ({ layer: 0, key })),
        },
        () => spots.forEach(({ key, next }) => put(0, key, next, id)),
      );
    }
  }

  // ---- Free keys of the layers that one held key opens ---------------------------------------------------

  const rooms = () => {
    const open = new Set(
      to.physical.keys.map((_, key) => {
        const hold = holdOf(
          layers[0].keys.get(key)?.intent ?? { kind: "none" },
        );
        return hold?.kind === "layer" ? hold.layerId : undefined;
      }),
    );
    return layers.flatMap(({ of }, layer) =>
      of && open.has(of) ? [layer] : [],
    );
  };
  const freeOf = (layer: number) =>
    grid.flatMap((row, r) =>
      row.flatMap((key, column) =>
        key !== undefined && isFree(now(layer, key))
          ? [{ layer, key, row: r, column }]
          : [],
      ),
    );

  const digits = homeless.filter(({ intent, layer }) => {
    const tap = tapOf(intent);
    return layer === 0 && tap !== undefined && DIGITS.includes(tap);
  });
  if (digits.filter(({ intent }) => misses(intent).length > 0).length > 4) {
    const cells = rooms()
      .flatMap((layer) =>
        [0, 1, 2].map((r) => freeOf(layer).filter(({ row }) => row === r)),
      )
      .find((row) => row.length === 10);
    if (cells) {
      const [{ layer, row }] = cells;
      apply(
        {
          id: "digits",
          what: DIGITS.map(press),
          where: `${["Upper", "Middle", "Lower"][row]} row of ${layers[layer].name}`,
          from: digits,
          to: cells,
        },
        () =>
          cells.forEach(({ column, key }) =>
            put(layer, key, press(DIGITS[column]), "digits"),
          ),
      );
    }
  }

  /** What nothing above has looked after, each thing once. */
  const left = () => {
    const named = new Set<string>();
    // The first layer is used most.
    const all = [...homeless].sort((one, two) => one.layer - two.layer);
    return all.flatMap((was) => {
      const tap = tapOf(was.intent);
      const intent = possible(tap === undefined ? was.intent : press(tap));
      if (!intent || holdOf(intent)) return [];
      if (modOf(tap) !== undefined || letterIn(intent)) return [];
      // Said no to, and not somewhere else instead.
      if (off.has("digits") && digits.includes(was)) return [];
      const parts = misses(intent).filter((part) => !named.has(part));
      parts.forEach((part) => named.add(part));
      return parts.length > 0 ? [{ was, intent }] : [];
    });
  };
  type Homeless = ReturnType<typeof left>[number];
  type Cell = ReturnType<typeof freeOf>[number];
  /** Gives each of them the nearest free key. */
  const settle = (all: Homeless[], cellsFor: (it: Homeless) => Cell[]) => {
    const used = new Set<string>();
    return all.flatMap((it) => {
      const isLeft = there.isLeft(it.was.key);
      const row = there.rowOf(it.was.key);
      const [best] = cellsFor(it)
        .filter(({ key, layer }) => !used.has(`${layer}:${key}`))
        .map((cell) => ({
          cell,
          far:
            Math.abs(cell.row - row) * 1.5 +
            (isLeft ? cell.column : 9 - cell.column) +
            cell.layer * 0.5,
        }))
        .sort((first, second) => first.far - second.far);
      if (!best) return [];
      used.add(`${best.cell.layer}:${best.cell.key}`);
      return [{ ...it, to: { layer: best.cell.layer, key: best.cell.key } }];
    });
  };
  const applyFree = (settled: ReturnType<typeof settle>, wasMade = false) => {
    new Set(settled.map(({ to: { layer } }) => layer)).forEach((layer) => {
      const id = `free ${layers[layer].of}`;
      const those = settled.filter(({ to: spot }) => spot.layer === layer);
      apply(
        {
          id,
          what: those.map(({ intent }) => intent),
          where: wasMade
            ? `New layer, ${layers[layer].where}`
            : `Free keys of ${layers[layer].name}`,
          from: those.map(({ was }) => was),
          to: those.map(({ to: spot }) => spot),
        },
        () =>
          those.forEach(({ intent, to: spot }) =>
            put(spot.layer, spot.key, intent, id),
          ),
      );
    });
  };
  // What was on the first layer is used most. It goes where one held key leads.
  const open = rooms();
  applyFree(
    settle(left(), ({ was }) =>
      open
        .filter((layer) => was.layer === 0 || layers[layer].of === was.layer)
        .flatMap(freeOf),
    ),
  );
  const more = left();
  if (more.length >= ENOUGH) {
    const thumb = [...here.thumbs[1], ...here.thumbs[0]].find((key) => {
      const intent = now(0, key);
      if (isFree(intent)) return true;
      return (
        intent?.kind === "press" &&
        intent.mode === "normal" &&
        !isModifierUsage(intent.usage) &&
        to.can(withHold(intent, { kind: "layer", layerId: MORE }))
      );
    });
    if (thumb !== undefined && layers.length < to.room) {
      const id = `free ${MORE}`;
      const intent = now(0, thumb);
      const layer = layers.length;
      const where = isFree(intent)
        ? "on a free thumb key"
        : `hold ${sayKey(thumb)}`;
      layers.push({ of: MORE, name: nameOf(MORE), where, keys: new Map() });
      applyFree(
        settle(more, () => freeOf(layer)),
        true,
      );
      if (off.has(id)) layers.pop();
      else {
        const hold: Hold = { kind: "layer", layerId: MORE };
        put(
          0,
          thumb,
          !intent || isFree(intent)
            ? { kind: "layer", layerId: MORE, mode: "hold" }
            : withHold(intent, hold),
          id,
        );
      }
    }
  }

  // ---- What is left --------------------------------------------------------------------------------------------

  const lost: Lost[] = [];
  const named = new Set<string>();
  for (const { of } of layers) {
    if (of === undefined || of === MORE) continue;
    theirs[of].forEach((intent, key) => {
      const gone = misses(intent);
      if (gone.length === 0 || gone.every((part) => named.has(part))) return;
      gone.forEach((part) => named.add(part));
      const why = to.can(intent) ? "place" : "firmware";
      lost.push({ layer: of, key, intent, why });
    });
  }
  return { layers, rules, lost };
}

/**
 * Copy is Cmd C on a Mac and Ctrl C everywhere else. A layout with keys for it is
 * written for one of them.
 */
function shortcutsFor(layers: Intent[][], { system }: Computer) {
  const isMac = system === "mac";
  const [theirs, mine] = isMac ? [CTRL, SUPER] : [SUPER, CTRL];
  const parts = (intent: Intent) => {
    const tap = tapOf(intent);
    if (tap === undefined || (tap >>> 16) % 256 !== 7) return undefined;
    return { mask: getHidImplicitModifierMask(tap), letter: tap & 0xffff, tap };
  };
  const count = (mask: number) =>
    new Set(
      layers.flat().flatMap((intent) => {
        const it = parts(intent);
        return it && it.mask & mask && EDITING.includes(it.letter)
          ? [it.letter]
          : [];
      }),
    ).size;
  if (count(theirs) < 2 || count(mine) > 0) return undefined;

  const isOne = (intent: Intent) => {
    const it = parts(intent);
    return it && it.mask & theirs && SHARED.includes(it.letter)
      ? it
      : undefined;
  };
  const keys = new Set<string>();
  const what = new Map<number, Intent>();
  layers.forEach((layer, of) =>
    layer.forEach((intent, key) => {
      const it = isOne(intent);
      if (!it) return;
      keys.add(`${of}:${key}`);
      what.set(it.tap, press(it.tap));
    }),
  );
  const change = (intent: Intent): Intent => {
    const it = isOne(intent);
    if (!it || (intent.kind !== "press" && intent.kind !== "hold-tap")) {
      return intent;
    }
    const usage = withHidImplicitModifiers(
      it.tap,
      (it.mask & ~theirs) | (isMac ? 0x08 : 0x01),
    );
    return intent.kind === "press"
      ? { ...intent, usage }
      : { ...intent, tap: usage };
  };
  return {
    keys,
    what: [...what.values()],
    where: isMac ? "With Cmd, as on a Mac" : "With Ctrl, as on your computer",
    change,
  };
}
