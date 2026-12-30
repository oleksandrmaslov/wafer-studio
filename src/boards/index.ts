// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * Real keyboards to look at without having one.
 *
 * Layouts and default keymaps from ZMK, MIT, The ZMK Contributors, except for
 * the WAFER (see below). They live in boards.json, which
 * scripts/build-boards.py writes from ZMK's own files. A board reports what its
 * firmware would report, no more: names that ZMK never gave a person's
 * behaviors, no Bluetooth where there is no radio, no lights where there are
 * none.
 */

import type {
  BehaviorBindingParametersSet,
  BehaviorParameterValueDescription,
  GetBehaviorDetailsResponse,
} from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import type {
  BehaviorBinding,
  Keymap,
  PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  createWaferFixture,
  type MockDeviceFixture,
} from "../rpc/mockFixtures";
import { boardShape } from "../studio/geometry";
import data from "./boards.json";

/** [name, "key"], [name, "layer"], [name, constant] or [name, min, max]. */
type StoredValue = (string | number)[];
interface StoredBehavior {
  name: string;
  sets: StoredValue[][][];
}
interface StoredBoard {
  id: string;
  name: string;
  /** The name the keyboard says itself. */
  device: string;
  note: string;
  source: string;
  usbOnly: boolean;
  active: number;
  /** `from` is where each key was in the layout the keymap is written for. */
  layouts: { name: string; keys: string; from?: string }[];
  behaviors: string;
  layers: { name: string; bindings: string }[];
  own?: Record<string, StoredBehavior>;
  /** On its keys, but only built after somebody switches it on. */
  off?: string;
}

const stock = data.behaviors as Record<string, StoredBehavior>;
const stored = data.boards as StoredBoard[];

const readKeys = (text: string): PhysicalLayout["keys"] =>
  text.split(",").map((key) => {
    const [x, y, width = 100, height = 100, r = 0, rx = 0, ry = 0] = key
      .split(" ")
      .map(Number);
    return { x, y, width, height, r, rx, ry };
  });

export interface BoardInfo {
  id: string;
  name: string;
  /** What there is to see on it, in a few words. */
  note: string;
  /** The keys of the layout it starts with. Their number is `keys.length`. */
  keys: PhysicalLayout["keys"];
  /** The names of all its layouts. */
  layouts: string[];
  /** Where the keymap is from: ZMK's own, or ours for a shape without one. */
  keymapSource: "zmk" | "studio";
}

/**
 * The WAFER is not part of ZMK, so boards.json does not have it. Its layout is
 * wafer_layout.dtsi from the firmware repository of the WAFER, its keymap is
 * close to the one it ships with. Both live in rpc/mockFixtures.ts.
 */
const WAFER = "wafer";
function describeWafer(): BoardInfo {
  const { physicalLayouts } = createWaferFixture();
  return {
    id: WAFER,
    name: "WAFER",
    note: "Split, with columns that fan out",
    keys: physicalLayouts[0].keys,
    layouts: physicalLayouts.map(({ name }) => name),
    keymapSource: "studio",
  };
}

export const BOARDS: readonly BoardInfo[] = stored.flatMap((board) => {
  const info: BoardInfo = {
    id: board.id,
    name: board.name,
    note: board.note,
    keys: readKeys(board.layouts[board.active].keys),
    layouts: board.layouts.map(({ name }) => name),
    keymapSource: board.source === "zmk" ? "zmk" : "studio",
  };
  // Next to the other small split keyboard.
  return board.id === "cradio" ? [info, describeWafer()] : [info];
});

const find = (id: string): StoredBoard => {
  const board = stored.find((entry) => entry.id === id);
  if (!board) throw new Error(`There is no demo keyboard "${id}"`);
  return board;
};

/** What ZMK sends for a behavior that is on a key but not in the firmware. */
export const NOT_BUILT = 0xffff;
/** What it sends for a key that has never been given anything. */
const EMPTY: BehaviorBinding = { behaviorId: 0, param1: 0, param2: 0 };

function describe([
  name,
  first,
  last,
]: StoredValue): BehaviorParameterValueDescription {
  const text = String(name);
  if (first === "layer") return { name: text, layerId: {} };
  if (first === "key") {
    // Six-key rollover and all consumer usages, the defaults of ZMK.
    return { name: text, hidUsage: { keyboardMax: 0xff, consumerMax: 0xfff } };
  }
  return last === undefined
    ? { name: text, constant: Number(first) }
    : { name: text, range: { min: Number(first), max: Number(last) } };
}

const setsOf = (
  sets: StoredValue[][][],
  isThere: (value: StoredValue) => boolean = () => true,
): BehaviorBindingParametersSet[] =>
  sets.map(([param1, param2]) => ({
    param1: param1.filter(isThere).map(describe),
    param2: param2.filter(isThere).map(describe),
  }));

/** Every behavior that comes with ZMK, by its name in a .keymap file. */
export const stockBehaviors = (): Map<
  string,
  Omit<GetBehaviorDetailsResponse, "id">
> =>
  new Map(
    Object.entries(stock).map(([ref, { name, sets }]) => [
      ref,
      { displayName: name, metadata: setsOf(sets) },
    ]),
  );

/** The keys of one layout of a demo keyboard. */
export const layoutOf = (id: string, index: number): PhysicalLayout => {
  const { keys, name } = find(id).layouts[index];
  return { name, keys: readKeys(keys) };
};

export interface BoardFixture extends MockDeviceFixture {
  /** The mock transport calls it when the layout changes. */
  moveToLayout?: (keymap: Keymap, from: number, to: number) => Keymap;
}

export interface FixtureOptions {
  /**
   * Leave out what the default build leaves out, although a key uses it. The
   * lights of the Sofle and the Reviung41, for example. Those keys then say
   * NOT_BUILT, exactly as the keyboard would.
   */
  defaultBuild?: boolean;
}

/** A keyboard for the mock transport, fresh from the box. */
export function createBoardFixture(
  id: string,
  { defaultBuild = false }: FixtureOptions = {},
): BoardFixture {
  if (id === WAFER) return createWaferFixture();
  const board = find(id);
  const missing = defaultBuild ? board.off?.split(" ") ?? [] : [];
  const refs = board.behaviors
    .split(" ")
    .filter((ref) => !missing.includes(ref));
  // ZMK counts behaviors from one, in the order it finds them. So the same
  // behavior has another number on another keyboard, here as there.
  const idOf = new Map(refs.map((ref, index) => [ref, index + 1]));

  const metadata = (sets: StoredValue[][][]) =>
    setsOf(
      sets,
      // The one value in ZMK that depends on whether there is a radio.
      ([name]) => !(board.usbOnly && name === "BLE Output"),
    );

  return {
    label: `${board.name} demo`,
    deviceInfo: {
      name: board.device,
      serialNumber: new TextEncoder().encode(`demo-${board.id}`),
    },
    behaviors: refs.map((ref, index) => {
      const { name, sets } = board.own?.[ref] ?? stock[ref];
      return { id: index + 1, displayName: name, metadata: metadata(sets) };
    }),
    physicalLayouts: board.layouts.map(({ name, keys }) => ({
      name,
      keys: readKeys(keys),
    })),
    activePhysicalLayoutIndex: board.active,
    moveToLayout: (keymap, from, to) => moveToLayout(id, keymap, from, to),
    keymap: {
      layers: board.layers.map(({ name, bindings }, index) => ({
        id: index,
        name,
        bindings: bindings.split(" ").map((binding) => {
          const [ref, param1 = "0", param2 = "0"] = binding.split(":");
          return {
            behaviorId: idOf.get(ref) ?? NOT_BUILT,
            param1: Number.parseInt(param1, 16),
            param2: Number.parseInt(param2, 16),
          };
        }),
      })),
      availableLayers: 4,
      maxLayerNameLength: 20,
    },
  };
}

/**
 * The keymap after switching to another layout of the same keyboard. ZMK moves
 * every binding along with its key. Keys the new layout does not have stay at
 * the end, out of sight, and come back with the old layout.
 */
export function moveToLayout(
  id: string,
  keymap: Keymap,
  from: number,
  to: number,
): Keymap {
  if (id === WAFER || from === to) return keymap;
  const { layouts } = find(id);
  const mapOf = (index: number) => layouts[index]?.from?.split(" ").map(Number);
  const [before, after] = [mapOf(from), mapOf(to)];
  const count = layouts[to].keys.split(",").length;

  return {
    ...keymap,
    layers: keymap.layers.map((layer) => {
      const home: BehaviorBinding[] = [];
      layer.bindings.forEach((binding, position) => {
        const place = before ? before[position] : position;
        if (place !== undefined && place >= 0) home[place] = binding;
      });
      const bindings: (BehaviorBinding | undefined)[] = after
        ? after.map((place) => home[place])
        : [...home];
      while (bindings.length > count && !bindings[bindings.length - 1]) {
        bindings.pop();
      }
      while (bindings.length < count) bindings.push(undefined);
      return {
        ...layer,
        bindings: Array.from(bindings, (binding) => binding ?? { ...EMPTY }),
      };
    }),
  };
}

// ---- Pictures ---------------------------------------------------------------

/** Between two keys, in 1/100 of a key. */
const GAP = 9;
const CORNER = 15;

export interface BoardDrawing {
  /** One closed path per key, in the order of the keys. */
  keys: {
    path: string;
    /** The middle, the size, how far it is turned, and how round it is. */
    x: number;
    y: number;
    w: number;
    h: number;
    r: number;
    corner: number;
  }[];
  /** The outermost edges of the keys, nothing around them. */
  box: { x: number; y: number; width: number; height: number };
}

/** The keys of a layout as flat, rounded shapes, turned as they lie. */
export function drawBoard(keys: PhysicalLayout["keys"]): BoardDrawing {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  const round = (value: number) => Math.round(value * 10) / 10;

  const drawn = boardShape({ name: "", keys }).keys.map((key) => {
    const angle = (key.r * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [a, b] = [(key.w - GAP) / 2, (key.h - GAP) / 2];
    const turned = (x: number, y: number) => [
      key.cx + x * cos - y * sin,
      key.cy + x * sin + y * cos,
    ];
    const at = (x: number, y: number) => turned(x, y).map(round).join(" ");
    const c = CORNER;
    const turn = `A${c} ${c} 0 0 1 `;
    // A rounded key reaches exactly one corner radius beyond these four points.
    for (const [x, y] of [
      turned(c - a, c - b),
      turned(a - c, c - b),
      turned(a - c, b - c),
      turned(c - a, b - c),
    ]) {
      left = Math.min(left, x - c);
      right = Math.max(right, x + c);
      top = Math.min(top, y - c);
      bottom = Math.max(bottom, y + c);
    }
    return {
      path:
        `M${at(c - a, -b)}L${at(a - c, -b)}${turn}${at(a, c - b)}` +
        `L${at(a, b - c)}${turn}${at(a - c, b)}` +
        `L${at(c - a, b)}${turn}${at(-a, b - c)}` +
        `L${at(-a, c - b)}${turn}${at(c - a, -b)}Z`,
      x: key.cx,
      y: key.cy,
      w: key.w - GAP,
      h: key.h - GAP,
      r: key.r,
      corner: CORNER,
    };
  });

  return {
    keys: drawn,
    box: {
      x: round(left),
      y: round(top),
      width: round(right - left),
      height: round(bottom - top),
    },
  };
}
