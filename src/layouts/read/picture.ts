// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { PhysicalLayout } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  bindingsOf,
  calculate,
  everyNode,
  parseTree,
  textOf,
} from "../../studio/model/keymapSource";
import { gather, type Files } from "./files";

type Keys = PhysicalLayout["keys"];

/** A keyboard as its firmware describes it. Studio draws the ones it knows better. */
export interface Picture {
  /** The file with it. */
  path: string;
  name: string;
  keys: Keys;
}

const FIELDS = 7;

/** Every `zmk,physical-layout` in a file. */
export async function readPictures(
  files: Files,
  path: string,
): Promise<Picture[]> {
  const whole = await gather(files, path);
  if (!whole) return [];
  return everyNode(parseTree(whole.text)).flatMap((node) => {
    if (!/zmk,physical-layout"/.test(node.props.get("compatible") ?? "")) {
      return [];
    }
    const keys = bindingsOf(node.props.get("keys") ?? "").map(([, ...cells]) =>
      cells.map((cell) => calculate(cell, () => undefined) ?? NaN),
    );
    if (
      keys.length === 0 ||
      !keys.every((cells) => cells.length === FIELDS && !cells.some(isNaN))
    ) {
      return [];
    }
    return [
      {
        path,
        name: textOf(node, "display-name") ?? "",
        keys: keys.map(([width, height, x, y, r, rx, ry]) => {
          // ZMK has no numbers below zero here, so people write 2^32 minus them.
          const turn = r | 0;
          return { width, height, x, y, r: turn, rx, ry };
        }),
      },
    ];
  });
}

/** As short as in boards.json: `x y`, and the rest when it is not the usual. */
export const writeKeys = (keys: Keys): string =>
  keys
    .map(({ height, r, rx, ry, width, x, y }) => {
      const all = [x, y, width, height, r, rx, ry];
      const usual = [NaN, NaN, 100, 100, 0, 0, 0];
      while (all.length > 2 && all[all.length - 1] === usual[all.length - 1]) {
        all.pop();
      }
      return all.join(" ");
    })
    .join(",");

export const readKeys = (text: string): Keys =>
  text.split(",").map((key) => {
    const [x, y, width = 100, height = 100, r = 0, rx = 0, ry = 0] = key
      .split(" ")
      .map(Number);
    return { x, y, width, height, r, rx, ry };
  });

const baseOf = (path: string) =>
  path.replace(/^.*\//, "").replace(/\..*$/, "").toLowerCase();

/** What the keyboard is called: `totem-layouts.dtsi` is for `totem.keymap`. */
export const boardName = (path: string) =>
  baseOf(path)
    .replace(/[-_]?(physical[-_]?)?layouts?$/, "")
    .replace(/[-_](left|right|common|default)$/, "")
    .replace(/[^a-z0-9]/g, "");

/** Files that may have a picture of the keyboard. */
export interface PicturePaths {
  /** They are for a keyboard of this name. */
  named: string[];
  /** Everything else that there is. */
  other: string[];
}

export function picturePaths(
  names: Iterable<string>,
  keymap: string,
): PicturePaths {
  const board = boardName(keymap);
  const folder = keymap.replace(/[^/]*$/, "");
  const rank = (path: string) =>
    (path.startsWith(folder) ? 0 : 1) + (/layout/.test(path) ? 0 : 2);
  const all = [...names]
    .filter(
      (path) =>
        /\.(dtsi|overlay|dts)$/.test(path) &&
        !/(^|\/)(zephyr|app|zmk)\//.test(path),
    )
    .sort(
      (left, right) => rank(left) - rank(right) || left.localeCompare(right),
    );
  const isNamed = (path: string) => boardName(path) === board;
  return {
    named: all.filter(isNamed),
    other: all.filter((path) => !isNamed(path)),
  };
}

/** Those of other repositories, which many keymaps ask for. */
const far = new Map<string, Promise<Picture[]>>();
function picturesAt(files: Files, path: string): Promise<Picture[]> {
  const read = async () =>
    // Most of these files are about wires. Only a few have a picture.
    /key_physical_attrs/.test((await files.text(path)) ?? "")
      ? readPictures(files, path)
      : [];
  if (!path.startsWith("//")) return read().catch(() => []);
  let pictures = far.get(path);
  if (!pictures) {
    pictures = read().catch(() => []);
    far.set(path, pictures);
  }
  return pictures;
}

/** The picture for a keymap with so many keys. */
export async function findPicture(
  files: Files,
  paths: readonly string[],
  count: number,
): Promise<Picture | undefined> {
  for (const path of paths) {
    const pictures = await picturesAt(files, path);
    const fits = pictures.find(({ keys }) => keys.length === count);
    if (fits) return fits;
  }
  return undefined;
}
