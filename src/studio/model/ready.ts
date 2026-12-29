// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorBinding,
  Keymap,
  PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { getHidImplicitModifierMask } from "../../behaviors/actionCatalog";
import {
  ALPHA_LAYOUTS,
  detectAlphaLayout,
  letterForUsageId,
  type AlphaLayout,
} from "../../keyboard/alphaLayouts";
import { declaredRows, readingOrder } from "../../keyboard/typeThrough";
import {
  kb,
  legendForUsage,
  media,
  usageForChar,
  type Computer,
} from "./computer";
import {
  tapOf,
  withHold,
  withTap,
  writeIntent,
  type Catalog,
  type Intent,
} from "./intent";
import type { Reading } from "./reach";
import { layerName, profileName, type ProfileNames } from "./view";

/**
 * Ready-made sets: the things nearly everybody builds by hand, done in one
 * step and one undo. Each one writes ordinary bindings, so nothing here is
 * special afterwards and every key can be changed on its own.
 */
export type Changes = Map<number, BehaviorBinding>;

/** The 3 × 10 block under the fingers. undefined where a board has no key. */
export type Grid = (number | undefined)[][];

export interface Alphas {
  layout: AlphaLayout;
  positions: number[];
}

const US: Computer = { language: "us", system: "windows" };

/** The letters on one layer, if they are a layout Studio knows. */
export function readAlphas(
  layer: Intent[] | undefined,
  order: number[],
): Alphas | undefined {
  if (!layer) return undefined;
  const positions: number[] = [];
  let letters = "";
  for (const position of order) {
    const tap = layer[position] && tapOf(layer[position]);
    if (tap === undefined || getHidImplicitModifierMask(tap) !== 0) continue;
    if (tap >>> 16 !== 7) continue;
    const letter = letterForUsageId(tap & 0xffff);
    if (!letter) continue;
    positions.push(position);
    letters += letter;
  }
  const layout = detectAlphaLayout(letters);
  return layout ? { layout, positions } : undefined;
}

export function readGrid(
  reading: Reading,
  layout: PhysicalLayout,
): Grid | undefined {
  const base = reading.intents[0];
  const alphas = readAlphas(base, readingOrder(layout));
  if (base && alphas) {
    const at = new Map<number, number>();
    base.forEach((intent, position) => {
      const tap = tapOf(intent);
      if (tap !== undefined && !at.has(tap)) at.set(tap, position);
    });
    return alphas.layout.rows.map((row) =>
      Array.from(row, (char) => {
        const usage = usageForChar(char, US);
        return usage === undefined ? undefined : at.get(usage);
      }),
    );
  }
  // Letters Studio does not know, on a board with three rows of ten or twelve.
  const rows = declaredRows(layout)?.filter(
    ({ length }) => length === 10 || length === 12,
  );
  if (!rows || rows.length < 3) return undefined;
  return rows
    .slice(0, 3)
    .map((row) => (row.length === 12 ? row.slice(1, 11) : row));
}

export interface ReadyContext {
  keymap: Keymap;
  reading: Reading;
  catalog: Catalog;
  computer: Computer;
  profiles: ProfileNames;
  layout: PhysicalLayout;
  layerIndex: number;
}

export interface Choice {
  id: string;
  label: string;
}

export interface Ready {
  id: string;
  title: string;
  /** What it is for, in the words of somebody who needs it. */
  why: string;
  /** What to know before using it. */
  note?: string;
  question?: string;
  /** It goes onto any layer, so the panel asks which one. */
  anywhere?: boolean;
  choices: Choice[];
  /** Empty when it does not fit this layer. `blocked` says why. */
  blocked?: string;
  /** It would cover the letters here. Another layer is the answer. */
  needsLayer?: boolean;
  build: (choice: string) => Changes;
}

const NO_GRID =
  "Studio can't tell which keys are under your fingers on this keyboard.";
const ON_LETTERS = "This would cover your letters.";

export function readySets(context: ReadyContext): Ready[] {
  const { keymap, reading, catalog, computer, profiles, layout, layerIndex } =
    context;
  const grid = readGrid(reading, layout);
  const layer = reading.intents[layerIndex] ?? [];
  const order = readingOrder(layout);
  const alphas = readAlphas(layer, order);
  const isLetters = Boolean(alphas) || layerIndex === 0;
  const sign = (id: number) => legendForUsage(kb(id), computer).text;

  const press = (usage: number | undefined) =>
    usage === undefined
      ? undefined
      : writeIntent({ kind: "press", usage, mode: "normal" }, catalog);

  const put = (
    cells: readonly (readonly [number, number, number | undefined])[],
  ): Changes => {
    const changes: Changes = new Map();
    for (const [row, column, usage] of cells) {
      const position = grid?.[row]?.[column];
      const binding = press(usage);
      if (position !== undefined && binding) changes.set(position, binding);
    }
    return changes;
  };

  const char = (value: string) => usageForChar(value, computer);

  // Right Alt is AltGr outside the US, which is a different key to a computer.
  const altIsAltGr = computer.language !== "us" && computer.system !== "mac";
  const holdOrders: Record<string, number[]> = {
    gacs: [0xe3, 0xe2, 0xe0, 0xe1],
    cags: [0xe0, 0xe2, 0xe3, 0xe1],
    gasc: [0xe3, 0xe2, 0xe1, 0xe0],
  };
  const homeRow = (choice: string): Changes => {
    const changes: Changes = new Map();
    const mods = holdOrders[choice] ?? holdOrders.gacs;
    const write = (column: number, id: number) => {
      const position = grid?.[1]?.[column];
      if (position === undefined) return;
      const intent = layer[position];
      if (!intent || tapOf(intent) === undefined) return;
      const binding = writeIntent(
        withHold(intent, { kind: "modifier", usage: kb(id) }),
        catalog,
      );
      if (binding) changes.set(position, binding);
    };
    mods.forEach((id, column) => {
      write(column, id);
      write(9 - column, id === 0xe2 && altIsAltGr ? id : id + 4);
    });
    return changes;
  };

  /**
   * Cell by cell, not letter by letter. Colemak has its O where QWERTY has the
   * semicolon, so counting only letters shifts everything after it by one key.
   */
  const moveLetters = (from: AlphaLayout, to: AlphaLayout): Changes => {
    const changes: Changes = new Map();
    const at = new Map<number, number>();
    layer.forEach((intent, position) => {
      const tap = tapOf(intent);
      if (tap !== undefined && !at.has(tap)) at.set(tap, position);
    });
    from.rows.forEach((row, line) => {
      Array.from(row).forEach((char, column) => {
        const own = usageForChar(char, US);
        const next = usageForChar(to.rows[line][column], US);
        const position = own === undefined ? undefined : at.get(own);
        if (position === undefined || next === undefined || own === next)
          return;
        const binding = writeIntent(withTap(layer[position], next), catalog);
        if (binding) changes.set(position, binding);
      });
    });
    return changes;
  };

  const sets: Ready[] = [
    {
      id: "home-row",
      title: "Home-row holds",
      why: "Hold a letter for Shift, Ctrl and the rest. Your hands stay where they are.",
      note: "How long a hold takes is set in your firmware. Studio can't change it.",
      question: "From little finger to index",
      choices: Object.entries(holdOrders).map(([id, mods]) => ({
        id,
        label: mods.map(sign).join("  "),
      })),
      blocked: !grid
        ? NO_GRID
        : catalog.modTaps.length === 0
          ? "This firmware has no Mod-Tap."
          : homeRow("gacs").size === 0
            ? "This layer has no letters on the home row."
            : undefined,
      build: homeRow,
    },
    {
      id: "arrows",
      anywhere: true,
      title: "Arrows",
      why: "Move and jump through text without leaving the home row.",
      question: "How should they sit?",
      choices: [
        { id: "row", label: "In a row" },
        { id: "tee", label: "Like arrow keys" },
      ],
      blocked: !grid ? NO_GRID : isLetters ? ON_LETTERS : undefined,
      build: (choice) =>
        choice === "tee"
          ? put([
              [0, 7, kb(0x52)],
              [1, 6, kb(0x50)],
              [1, 7, kb(0x51)],
              [1, 8, kb(0x4f)],
              [0, 6, kb(0x4a)],
              [0, 8, kb(0x4d)],
              [0, 9, kb(0x4b)],
              [1, 9, kb(0x4e)],
            ])
          : put([
              [1, 5, kb(0x50)],
              [1, 6, kb(0x51)],
              [1, 7, kb(0x52)],
              [1, 8, kb(0x4f)],
              [2, 5, kb(0x4a)],
              [2, 6, kb(0x4e)],
              [2, 7, kb(0x4b)],
              [2, 8, kb(0x4d)],
            ]),
    },
    {
      id: "numbers",
      anywhere: true,
      title: "Number block",
      why: "A number pad under your right hand, with 0 beside the 1.",
      question: "What should it send?",
      choices: [
        { id: "row", label: "Number keys" },
        { id: "pad", label: "Number pad" },
      ],
      blocked: !grid ? NO_GRID : isLetters ? ON_LETTERS : undefined,
      build: (choice) => {
        const digit = (value: number) =>
          choice === "pad"
            ? kb(value === 0 ? 0x62 : 0x58 + value)
            : char(String(value));
        return put([
          [0, 6, digit(7)],
          [0, 7, digit(8)],
          [0, 8, digit(9)],
          [1, 6, digit(4)],
          [1, 7, digit(5)],
          [1, 8, digit(6)],
          [2, 5, digit(0)],
          [2, 6, digit(1)],
          [2, 7, digit(2)],
          [2, 8, digit(3)],
          [0, 9, char("-")],
          [1, 9, char("+")],
        ]);
      },
    },
    {
      id: "brackets",
      anywhere: true,
      title: "Brackets",
      why: "All brackets for code in pairs, printed right in your computer's language.",
      choices: [],
      blocked: !grid
        ? NO_GRID
        : isLetters
          ? ON_LETTERS
          : char("{") === undefined
            ? "Studio doesn't know the brackets of this language on your system."
            : undefined,
      build: () =>
        put([
          [0, 6, char("{")],
          [0, 7, char("}")],
          [1, 6, char("(")],
          [1, 7, char(")")],
          [2, 6, char("[")],
          [2, 7, char("]")],
          [0, 8, char("<")],
          [0, 9, char(">")],
          [1, 8, char("/")],
          [1, 9, char("\\")],
          [2, 8, char("|")],
          [2, 9, char("~")],
        ]),
    },
    {
      id: "media",
      anywhere: true,
      title: "Music and volume",
      why: "Play, skip and volume under the right hand.",
      choices: [],
      blocked: !grid ? NO_GRID : isLetters ? ON_LETTERS : undefined,
      build: () =>
        put([
          [1, 6, media(0xb6)],
          [1, 7, media(0xea)],
          [1, 8, media(0xe9)],
          [1, 9, media(0xb5)],
          [0, 7, media(0xe2)],
          [0, 8, media(0xcd)],
        ]),
    },
    {
      id: "computers",
      anywhere: true,
      title: "Switch computers",
      why: `Jump between ${profileName(0, profiles)}, ${profileName(1, profiles)} and the others over Bluetooth.`,
      choices: [],
      blocked: !grid
        ? NO_GRID
        : catalog.bluetooth === undefined
          ? "This keyboard has no Bluetooth."
          : isLetters
            ? ON_LETTERS
            : undefined,
      build: () => {
        const changes: Changes = new Map();
        const select = catalog.behaviors[catalog.bluetooth ?? -1]?.metadata
          .flatMap((set) => set.param1)
          .find(({ name }) => /^select/i.test(name))?.constant;
        if (catalog.bluetooth === undefined || select === undefined) {
          return changes;
        }
        for (let index = 0; index < 5; index += 1) {
          const position = grid?.[1]?.[index];
          if (position === undefined) continue;
          changes.set(position, {
            behaviorId: catalog.bluetooth,
            param1: select,
            param2: index,
          });
        }
        return changes;
      },
    },
    {
      id: "letters",
      title: "Other letters",
      why: "Try Colemak or Dvorak. Letters move, holds stay under the same fingers.",
      question: alphas ? `Now ${alphas.layout.name}. Change to` : undefined,
      choices: ALPHA_LAYOUTS.filter(({ id }) => id !== alphas?.layout.id).map(
        ({ id, name }) => ({ id, label: name }),
      ),
      blocked: alphas
        ? undefined
        : "There is no complete set of letters on this layer.",
      build: (choice) => {
        const target = ALPHA_LAYOUTS.find(({ id }) => id === choice);
        return target && alphas
          ? moveLetters(alphas.layout, target)
          : new Map();
      },
    },
    {
      id: "copy",
      anywhere: true,
      title: "Copy a layer",
      why: "Start from a layer you have and change only what differs.",
      question: "Copy from",
      choices: keymap.layers
        .filter((_, index) => index !== layerIndex)
        .map(({ id }) => ({
          id: String(id),
          label: layerName(keymap.layers, id),
        })),
      blocked:
        keymap.layers.length < 2
          ? "There is only one layer so far."
          : undefined,
      build: (choice) => {
        const source = keymap.layers.find(({ id }) => String(id) === choice);
        return new Map(
          (source?.bindings ?? []).map((binding, position) => [
            position,
            { ...binding },
          ]),
        );
      },
    },
  ];
  return sets.map((set) =>
    set.blocked === ON_LETTERS ? { ...set, needsLayer: true } : set,
  );
}
