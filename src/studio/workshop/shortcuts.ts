// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { withHidImplicitModifiers } from "../../behaviors/actionCatalog";
import { kb, usageForChar, type Computer } from "../model/computer";

/** Combinations people know by what they do and not by their keys. */
export interface Shortcut {
  name: string;
  usage: number;
  /** Other words for it. */
  words: string;
}

export const CTRL = 0x01;
export const SHIFT = 0x02;
export const ALT = 0x04;
export const GUI = 0x08;

/** [name, letter, more than Ctrl or Command, other words]. */
const EVERYWHERE: readonly [string, string, number, string][] = [
  ["Copy", "c", 0, ""],
  ["Paste", "v", 0, "insert"],
  ["Cut", "x", 0, ""],
  ["Undo", "z", 0, "back"],
  ["Redo", "z", SHIFT, "again"],
  ["Select all", "a", 0, "everything"],
  ["Save", "s", 0, ""],
  ["Find", "f", 0, "search"],
  ["New tab", "t", 0, "browser"],
  ["Close tab", "w", 0, "browser window"],
  ["Last closed tab", "t", SHIFT, "browser reopen"],
  ["Print", "p", 0, "printer"],
];

/** [name, usage, modifiers, other words], where the systems differ. */
const MAC: readonly [string, number, number, string][] = [
  ["Next program", kb(0x2b), GUI, "switch app window alt tab"],
  ["Screenshot", kb(0x21), GUI | SHIFT, "capture picture screen"],
  ["Lock the screen", kb(0x14), GUI | CTRL, "lock"],
  ["Spotlight", kb(0x2c), GUI, "search launcher"],
];
const OTHERS: readonly [string, number, number, string][] = [
  ["Next program", kb(0x2b), ALT, "switch app window alt tab"],
  ["Lock the screen", kb(0x0f), GUI, "lock"],
  ["Close the window", kb(0x3d), ALT, "quit exit"],
];
const WINDOWS: readonly [string, number, number, string][] = [
  ["Screenshot", kb(0x16), GUI | SHIFT, "capture snip screen"],
  ["Show the desktop", kb(0x07), GUI, "minimize"],
];

export function shortcutsFor(computer: Computer): Shortcut[] {
  const { system } = computer;
  const main = system === "mac" ? GUI : CTRL;
  const own =
    system === "mac"
      ? MAC
      : system === "windows"
        ? [...OTHERS, ...WINDOWS]
        : OTHERS;
  return [
    ...EVERYWHERE.flatMap(([name, letter, more, words]) => {
      const base = usageForChar(letter, computer);
      return base === undefined
        ? []
        : [{ name, usage: withHidImplicitModifiers(base, main | more), words }];
    }),
    ...own.map(([name, base, mask, words]) => ({
      name,
      usage: withHidImplicitModifiers(base, mask),
      words,
    })),
  ];
}

export const shortcutName = (usage: number, computer: Computer) =>
  shortcutsFor(computer).find((shortcut) => shortcut.usage === usage)?.name;
