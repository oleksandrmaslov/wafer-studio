// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  bindingsOf,
  everyNode,
  parseTree,
  textOf,
  type Node,
} from "../../studio/model/keymapSource";
import { gather, type Files } from "./files";
import {
  findPicture,
  picturePaths,
  writeKeys,
  type PicturePaths,
} from "./picture";
import { blockOf, isShifted, lettersOf, shapeFor, type Letters } from "./shape";
import { readMade, real, tokenReader } from "./tokens";

/** What a .keymap says, for the gallery. */
export interface Found {
  /** The keyboard in Studio that has its shape, and which layout of it. */
  board?: string;
  shape?: number;
  /** Or its own shape, as in boards.json, and where the letters are on it. */
  drawn?: { keys: string; block: Letters };
  letters: string;
  has: string[];
  combos: number;
  /** Name, and what is on the keys. */
  layers: [string, string][];
  /** The files it is made of. */
  parts: string[];
}

/** Why a file is not in the gallery, as a sentence for the person who wants it there. */
export class NotALayout extends Error {}

const isKeymap = (node: Node) =>
  /zmk,keymap/.test(node.props.get("compatible") ?? "") ||
  node.name === "keymap";

const nameOf = (node: Node) =>
  (
    textOf(node, "display-name")?.trim() ||
    textOf(node, "label")?.trim() ||
    node.name
      .replace(/[_-]?layer[_-]?|^l_/gi, " ")
      .replace(/_/g, " ")
      .trim()
  ).slice(0, 20);

export interface Options {
  /** What the person can switch on in their files. */
  defines?: readonly string[];
  /** Where to look for a picture of the keyboard. */
  pictures?: PicturePaths;
}

export async function readLayout(
  files: Files,
  path: string,
  { defines, pictures = picturePaths(files.names, path) }: Options = {},
): Promise<Found> {
  const whole = await gather(files, path, defines);
  if (!whole) throw new NotALayout(`There is no ${path}.`);
  const root = parseTree(whole.text);
  const nodes = everyNode(root);
  const tokenOf = tokenReader(readMade(root), whole.macros);

  let layers = nodes
    .filter(isKeymap)
    .flatMap(({ children }) => children)
    .flatMap((node): [string, string[]][] => {
      const keys = bindingsOf(node.props.get("bindings") ?? "").map(tokenOf);
      return keys.length > 0 ? [[nameOf(node), keys]] : [];
    });
  if (layers.length === 0) throw new NotALayout("There are no layers in it.");

  const [[, base]] = layers;
  const count = base.length;
  const known = (isByName: boolean) => {
    const found = shapeFor(path, base, isByName);
    return found && !isShifted(base, found.block) ? found : undefined;
  };
  /*
   * A keyboard that Studio knows by name, then one that its own firmware describes, then
   * one with as many keys and the letters in the same places.
   */
  let shape = known(true);
  let picture = shape
    ? undefined
    : await findPicture(files, pictures.named, count);
  if (!shape && !picture) {
    shape = known(false);
    if (!shape) picture = await findPicture(files, pictures.other, count);
  }
  if (!shape && !picture) {
    throw new NotALayout(
      `Studio has no picture of this keyboard with ${count} keys.`,
    );
  }
  const block = shape?.block ?? blockOf(base, picture?.keys ?? []);
  if (!block) {
    throw new NotALayout(
      "Studio can't tell where the letters are on this keyboard.",
    );
  }
  // Room that somebody kept free says nothing.
  layers = layers.filter(([, keys]) => keys.length === count);
  const isEmpty = ([, keys]: [string, string[]]) =>
    keys.filter((token) => token !== "-" && token !== ".").length < 2;
  while (layers.length > 1 && isEmpty(layers[layers.length - 1])) layers.pop();
  if (layers.length < 2) throw new NotALayout("It has only one layer.");
  layers = layers.map(([name, keys]) => [
    name,
    keys.map((token) => real(token, layers.length)),
  ]);

  const flat = layers.flatMap(([, keys]) => keys);
  const held = block.filter(
    (place) => place !== undefined && layers[0][1][place].startsWith("mt:"),
  ).length;
  const combos = nodes
    .filter(
      ({ name, props }) =>
        /zmk,combos/.test(props.get("compatible") ?? "") || name === "combos",
    )
    .reduce((sum, { children }) => sum + children.length, 0);
  const has = Object.entries({
    holds: held >= 4,
    sticky: flat.filter((token) => token.startsWith("sk:")).length >= 2,
    combos: combos > 0,
    mouse: flat.filter((token) => /^(mkp|mmv|msc)/.test(token)).length >= 3,
  }).flatMap(([name, isThere]) => (isThere ? [name] : []));

  return {
    ...(shape
      ? { board: shape.board, shape: shape.shape }
      : { drawn: { keys: writeKeys(picture!.keys), block } }),
    letters: lettersOf(layers[0][1], block),
    has,
    combos,
    layers: layers.map(([name, keys]) => [name, keys.join(" ")]),
    parts: [...whole.parts, ...(picture ? [picture.path] : [])],
  };
}
