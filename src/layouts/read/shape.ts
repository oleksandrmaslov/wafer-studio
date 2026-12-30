// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { PhysicalLayout } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import data from "../../boards/boards.json";
import { declaredRows, readingOrder } from "../../keyboard/typeThrough";

/** Orders of the thirty letters that have a name, in three rows of ten. */
const LETTERS: Readonly<Record<string, string>> = {
  QWERTY: "qwertyuiop asdfghjkl; zxcvbnm,./",
  QWERTZ: "qwertzuiop asdfghjkl; yxcvbnm,./",
  AZERTY: "azertyuiop qsdfghjklm wxcvbn,;:!",
  Colemak: "qwfpgjluy; arstdhneio zxcvbkm,./",
  "Colemak-DH": "qwfpbjluy; arstgmneio zxcdvkh,./",
  Dvorak: "',.pyfgcrl aoeuidhtns ;qjkxbmwvz",
  Workman: "qdrwbjfup; ashtgyneoi zxmcvkl,./",
  Graphite: "bldwz'foujy nrtsgyhaei qxmcvkp.-/",
  Gallium: "bldcvjyou, nrtsgphaei xqmwzkf';.",
  Canary: "wlypbzfou' crstgmneia qjvdkxh/,.",
  Sturdy: "vmlcpxfouj strdgynaei zkqgwbh';.",
  Engram: "byou'\"ldwv ciea,.htsn gxjk-?rmfp",
};
const rowsOf = (name: string) => LETTERS[name].replace(/ /g, "");

const CODES: Readonly<Record<string, number>> = {
  ...Object.fromEntries(
    Array.from({ length: 26 }, (_, at) => [
      String.fromCharCode(97 + at),
      4 + at,
    ]),
  ),
  ";": 0x33,
  "'": 0x34,
  ",": 0x36,
  ".": 0x37,
  "/": 0x38,
  "-": 0x2d,
};
const BY_CODE = new Map(Object.entries(CODES).map(([sign, at]) => [at, sign]));

/** Where the thirty letters are, in three rows of ten. */
export type Letters = readonly (number | undefined)[];

export interface Shape {
  board: string;
  shape: number;
  count: number;
  block: Letters;
}

/** Every shape that Studio can draw. The keymaps of the demo keyboards are QWERTY. */
export const SHAPES: readonly Shape[] = data.boards.flatMap((board) => {
  const base = board.layers[0].bindings
    .split(" ")
    .map((binding) => binding.split(":").pop());
  return board.layouts.flatMap((layout, shape): Shape[] => {
    const count = layout.keys.split(",").length;
    const from = "from" in layout ? (layout.from as string) : undefined;
    const order = from
      ? from.split(" ").map(Number)
      : Array.from({ length: count }, (_, at) => at);
    const placeOf = new Map(
      order.flatMap((place, at) => (base[place] ? [[base[place], at]] : [])),
    );
    const block = [...rowsOf("QWERTY")].map((sign) =>
      placeOf.get((0x70000 + CODES[sign]).toString(16)),
    );
    // The last few are signs, and not everywhere where they belong.
    const isWhole = [...block.slice(0, 19), ...block.slice(20, 27)].every(
      (place) => place !== undefined,
    );
    return isWhole ? [{ board: board.id, shape, count, block }] : [];
  });
});

/** The same number of keys is not the same keyboard. These need a name. */
const NAMED: Readonly<Record<string, RegExp>> = {
  kyria: /kyria/i,
  lily58: /lily|leeloo|starry/i,
  reviung41: /reviung/i,
  sofle: /sof/i,
  planck: /planck|zlant|grid|ortho|contra|4x12/i,
  jian: /jian/i,
  bt60: /60|hhkb|bt/i,
  tofu65: /65|tofu/i,
  tkl: /tkl|87/i,
};

/** A keymap with such a name is for that keyboard, also when its letters are few. */
const CALLED: Readonly<Record<string, RegExp>> = {
  corne: /corne|crkbd|chocofi/i,
  cradio: /cradio|sweep|swept|ferris|hypergolic|urchin/i,
  glove80: /glove80/i,
  kyria: /kyria/i,
  lily58: /lily58/i,
  reviung41: /reviung41/i,
  sofle: /sofle/i,
};
const MANY_LETTERS = 24;
const SOME_LETTERS = 10;

/** The key of the keyboard that a token taps, if it is a plain one. */
function tapped(token: string): number | undefined {
  const last = token.split(":").pop() ?? "";
  return /^(700)?[0-9a-f]{2}$/.test(last)
    ? Number.parseInt(last.slice(-2), 16)
    : undefined;
}
const isLetter = (code: number | undefined) =>
  code !== undefined && code >= 4 && code <= 0x1d;

export function shapeFor(
  path: string,
  layer: readonly string[],
  /** Only the keyboard that has this name. */
  isByName: boolean,
): Shape | undefined {
  const file = path.replace(/^.*\//, "");
  return SHAPES.find(({ block, board, count }) => {
    if (count !== layer.length) return false;
    if (isByName && !CALLED[board]?.test(file)) return false;
    if (NAMED[board] && !NAMED[board].test(file)) return false;
    const seen = new Set(
      block.flatMap((place) =>
        place === undefined ? [] : [tapped(layer[place])],
      ),
    );
    const least = CALLED[board]?.test(file) ? SOME_LETTERS : MANY_LETTERS;
    return [...seen].filter(isLetter).length >= least;
  });
}

export function lettersOf(
  layer: readonly string[],
  block: Letters,
  least = 25,
): string {
  const same = (name: string) =>
    [...rowsOf(name)].filter((sign, at) => {
      const place = block[at];
      return place !== undefined && tapped(layer[place]) === CODES[sign];
    }).length;
  const [best] = Object.keys(LETTERS)
    .map((name) => ({ name, count: same(name) }))
    .sort((left, right) => right.count - left.count);
  return best.count >= least ? best.name : "";
}

/** The name of the order that the letters have when they are read key by key. */
function orderOf(
  layer: readonly string[],
  positions: Iterable<number> = layer.keys(),
): string {
  const order = [...positions].flatMap((place) => {
    const code = tapped(layer[place]);
    return isLetter(code) ? [BY_CODE.get(code!)!] : [];
  });
  return (
    Object.keys(LETTERS).find((name) => {
      const rows = [...rowsOf(name)].filter((sign) => /[a-z]/.test(sign));
      return (
        rows.filter((sign, at) => sign === order[at]).length >= MANY_LETTERS
      );
    }) ?? ""
  );
}

/**
 * The letters are in an order that everybody knows, but not where this shape has them.
 * Then it is another keyboard with as many keys, and the picture would be wrong.
 */
export const isShifted = (layer: readonly string[], block: Letters): boolean =>
  orderOf(layer) !== "" && !lettersOf(layer, block, 18);

/** Where the letters are on a keyboard that Studio only knows from its own picture. */
export function blockOf(
  layer: readonly string[],
  keys: PhysicalLayout["keys"],
): Letters | undefined {
  const layout = { name: "", keys };
  const name = orderOf(layer) || orderOf(layer, readingOrder(layout));
  if (name) {
    const placeOf = new Map<number, number>();
    layer.forEach((token, place) => {
      const code = tapped(token);
      if (code !== undefined && !placeOf.has(code)) placeOf.set(code, place);
    });
    return [...rowsOf(name)].map((sign) => placeOf.get(CODES[sign]));
  }
  // An order of their own. Three rows of ten or twelve have to be the letters.
  const isMostlyLetters = (row: readonly number[]) =>
    row.filter((place) => isLetter(tapped(layer[place]))).length >= 6;
  const rows = (declaredRows(layout) ?? [])
    .filter(isMostlyLetters)
    .filter(({ length }) => length === 10 || length === 12);
  return rows.length === 3
    ? rows.flatMap((row) => (row.length === 12 ? row.slice(1, 11) : row))
    : undefined;
}
