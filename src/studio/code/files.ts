// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  Keymap,
  PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { fileName } from "../download";
import type { ViewContext } from "../model/view";
import { writeKeymapFile, type Spot } from "../model/keymapFile";
import { workshopFor } from "../workshop/store";
import { declaredRows } from "../../keyboard/typeThrough";
import type { OwnCode } from "./own";

export interface CodeFile {
  name: string;
  text: string;
  /** Where the keys stand in it. */
  spots: Spot[];
}

export interface Files {
  keymap: CodeFile;
  conf: CodeFile;
  guessed: string[];
  /** The part of the Build tab, on its own. */
  built: string;
}

export interface Desk {
  device?: { name?: string; serial?: string };
  context: ViewContext;
  layout: PhysicalLayout | undefined;
  order: number[];
}

/** The files of this keyboard, with the layers as given. */
export function writeFiles(
  { device, context, layout, order }: Desk,
  keymap: Keymap,
  own: OwnCode,
): Files {
  const name = device?.name ?? "keyboard";
  const built = workshopFor(device?.serial).write(context, {
    layerNumber: (id) => keymap.layers.findIndex((layer) => layer.id === id),
  });
  const later = new Map<number, Map<number, string>>();
  for (const { layerId, key, text } of own.later) {
    const keys = later.get(layerId) ?? new Map<number, string>();
    later.set(layerId, keys.set(key, text));
  }
  const file = writeKeymapFile(
    keymap,
    context.catalog,
    (layout && declaredRows(layout)) ?? [order],
    name,
    built,
    {
      head: own.head,
      later,
      inside: new Map(own.inside.map(({ layerId, text }) => [layerId, text])),
    },
  );
  const conf = [
    ...new Set([...own.conf.split("\n"), ...built.conf].filter(Boolean)),
  ];
  return {
    guessed: file.guessed,
    built: built.nodes,
    keymap: {
      name: `${fileName(name)}.keymap`,
      text: file.text,
      spots: file.spots,
    },
    conf: {
      name: `${fileName(name)}.conf`,
      text: conf.length > 0 ? `${conf.join("\n")}\n` : "",
      spots: [],
    },
  };
}
