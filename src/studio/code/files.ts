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
import { isSpot, tunedKeys } from "../workshop/tuning";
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
  /** The part of the Firmware tab, on its own. */
  built: string;
  /** What that part needs. */
  includes: readonly string[];
  /** The keys that say something else than the keyboard does. */
  later: OwnCode["later"];
}

export interface Desk {
  device?: { name?: string; serial?: string };
  context: ViewContext;
  layout: PhysicalLayout | undefined;
  order: number[];
  /** What the files are called in the config they come from. */
  names?: { keymap?: string; conf?: string };
}

/** The files of this keyboard, with the layers as given. */
export function writeFiles(
  { device, context, layout, names, order }: Desk,
  keymap: Keymap,
  own: OwnCode,
): Files {
  const name = device?.name ?? "keyboard";
  const workshop = workshopFor(device?.serial);
  const built = workshop.write(context, {
    layerNumber: (id) => keymap.layers.findIndex((layer) => layer.id === id),
  });
  const tuned = tunedKeys(workshop.recipes, keymap, context.catalog).map(
    ({ key, layerId, text }) => ({ key, layerId, text }),
  );
  const waiting = [
    ...tuned.filter(
      (entry) => !own.later.some((other) => isSpot(entry, other)),
    ),
    ...own.later,
  ];
  const later = new Map<number, Map<number, string>>();
  const isGone = (layerId: number, key: number) => {
    const id = keymap.layers.find((layer) => layer.id === layerId)?.bindings[
      key
    ]?.behaviorId;
    return id !== undefined && id !== 0 && !context.catalog.behaviors[id];
  };
  const absent = (own.absent ?? []).filter(({ key, layerId }) =>
    isGone(layerId, key),
  );
  for (const { layerId, key, text } of [...absent, ...waiting]) {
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
      spare: Math.max(keymap.availableLayers, own.spare ?? 0),
      isWhole: Boolean(names?.keymap),
    },
  );
  const conf = [
    ...new Set([...own.conf.split("\n"), ...built.conf].filter(Boolean)),
  ];
  return {
    guessed: file.guessed,
    built: built.nodes,
    includes: built.includes,
    later: waiting,
    keymap: {
      name: names?.keymap ?? `${fileName(name)}.keymap`,
      text: file.text,
      spots: file.spots,
    },
    conf: {
      name:
        names?.conf ??
        names?.keymap?.replace(/keymap$/, "conf") ??
        `${fileName(name)}.conf`,
      text: conf.length > 0 ? `${conf.join("\n")}\n` : "",
      spots: [],
    },
  };
}
