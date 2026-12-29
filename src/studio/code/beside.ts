// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Keymap } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import type { Catalog } from "../model/intent";
import { readKeymapFile } from "../model/keymapFile";
import { everyNode, parseTree, preprocess } from "../model/keymapSource";
import { splitSource, type OwnCode } from "./own";

export const includesIn = (text: string) =>
  text.split("\n").filter((line) => line.startsWith("#include"));

/** What stands in the layers of a file and the keyboard does not tell. */
export function readBeside(
  source: string,
  keymap: Keymap,
  catalog: Catalog,
): Pick<OwnCode, "inside" | "absent"> {
  const inside: OwnCode["inside"] = [];
  const absent: OwnCode["later"] = [];
  try {
    readKeymapFile(source, keymap, catalog).layers.forEach((layer, index) => {
      const layerId = keymap.layers[index]?.id;
      if (layerId === undefined) return;
      if (layer.inside) inside.push({ layerId, text: layer.inside });
      layer.bindings.forEach((binding, key) => {
        if (!binding) absent.push({ layerId, key, text: layer.texts[key] });
      });
    });
  } catch {
    // Written for a different number of keys. Then the file has to be opened.
  }
  return { absent, inside };
}

/** What of a config is not on the keyboard, and stays when Studio writes it. */
export type Around = Pick<OwnCode, "head" | "conf" | "inside" | "absent">;

/**
 * Takes everything around the keys out of the files of a config. Throws when
 * Studio could not put them back in one piece: a keymap made of macros has no
 * place where the layers begin and end.
 */
export function aroundConfig(
  source: string,
  conf: string,
  keymap: Keymap,
  catalog: Catalog,
  /** The file as Studio writes it without anything around it. */
  plain: { text: string; built: string },
  keyCount: number | undefined,
): Around {
  const { layers } = readKeymapFile(source, keymap, catalog, keyCount);
  if (layers.length > keymap.layers.length) {
    throw new Error(
      `This file has ${layers.length} layers and your keyboard has ${keymap.layers.length}. Flash the firmware that belongs to it first, or the others would be gone.`,
    );
  }
  const { built, head } = splitSource(source, new Set(includesIn(plain.text)));
  const isLeft = everyNode(parseTree(preprocess(head).text)).some(({ props }) =>
    /zmk,keymap/.test(String(props.get("compatible") ?? "")),
  );
  if (isLeft) {
    throw new Error(
      "The layers in this file are made by macros. Studio can read them, but not write them back without breaking the file.",
    );
  }
  return {
    // Built in another browser: here it is code like all the rest.
    head: built && !plain.built ? `${head}\n\n${built}`.trim() : head,
    conf: conf.trim(),
    ...readBeside(source, keymap, catalog),
  };
}
