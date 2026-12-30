// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorBinding,
  Keymap,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { bindingEquals } from "../../keyboard/keymapDraft";
import {
  bindingText,
  guessRef,
  readKeymapFile,
  REFS,
  type ReadKeymap,
} from "../model/keymapFile";
import { normalizeName } from "../../behaviors/behaviorKinds";
import type { StudioModel } from "../useStudio";
import {
  isNotYet,
  withNewLayers,
  type ProposedKey,
} from "../assistant/proposal";
import type { CodeFile } from "./files";
import { checkConf, checkNames, checkShape } from "./check";
import { NOTHING, splitSource, type OwnCode } from "./own";

export interface Reading {
  own: OwnCode;
  /** What the keyboard can take right now. */
  keys: ProposedKey[];
  newLayers: string[];
  renames: { layer: number; name: string }[];
  /** Something in it only works with the next firmware. */
  needsBuild: boolean;
  problems: string[];
}

const same = (left: string, right: string) =>
  left.replace(/\s+/g, " ").trim() === right.replace(/\s+/g, " ").trim();

/** New layers are &trans all over, as the keyboard makes them. */
export function filled(keymap: Keymap, studio: StudioModel): Keymap {
  const trans = Object.values(studio.catalog.behaviors).find(
    ({ displayName }) => normalizeName(displayName) === "transparent",
  );
  const count = keymap.layers[0]?.bindings.length ?? 0;
  return {
    ...keymap,
    layers: keymap.layers.map((layer) =>
      isNotYet(layer.id)
        ? {
            ...layer,
            bindings: Array.from({ length: count }, () => ({
              behaviorId: trans?.id ?? 0,
              param1: 0,
              param2: 0,
            })),
          }
        : layer,
    ),
  };
}

/**
 * Reads files that somebody wrote. The layers go to the board, as far as this
 * firmware can do them. All the rest is kept as it is written, for the build.
 */
export function readCode(
  studio: StudioModel,
  source: string,
  conf: string,
): Reading {
  const { catalog, editor, keymap, own: before } = studio;
  const empty: Reading = {
    own: before,
    keys: [],
    newLayers: [],
    renames: [],
    needsBuild: false,
    problems: [],
  };
  const fail = (problems: string[]): Reading => ({ ...empty, problems });
  if (!keymap) return fail(["No keyboard is open."]);

  const shape = [...checkShape(source), ...checkConf(conf)];
  if (shape.length > 0) return fail(shape);

  // What Studio writes by itself is not somebody's code.
  const plain = studio.filesOf(keymap, NOTHING);
  const known = new Set(
    plain.keymap.text.split("\n").filter((line) => line.startsWith("#include")),
  );
  const parts = splitSource(source, known);
  if (parts.built !== undefined && !same(parts.built, plain.built)) {
    return fail([
      "The block between the two comments of the Firmware tab was changed. Leave it as it is, change it with build_recipe, or write your own next to it under another name.",
    ]);
  }

  const keyCount = studio.shape.keys.length;
  let read: ReadKeymap;
  let newLayers: string[];
  let next: Keymap;
  try {
    const first = readKeymapFile(source, keymap, catalog, keyCount);
    if (first.layers.length < keymap.layers.length) {
      return fail([
        `The file has ${first.layers.length} layers and the keyboard ${keymap.layers.length}. Keep all of them, a layer is removed in Studio.`,
      ]);
    }
    newLayers = first.layers
      .slice(keymap.layers.length)
      .map(({ name }, index) =>
        (name || `Layer ${keymap.layers.length + index + 1}`).slice(0, 20),
      );
    if (newLayers.length > keymap.availableLayers) {
      return fail([
        `The keyboard has room for ${keymap.availableLayers} more layers, not ${newLayers.length}.`,
      ]);
    }
    next = filled(withNewLayers(keymap, newLayers), studio);
    read =
      newLayers.length > 0
        ? readKeymapFile(source, next, catalog, keyCount)
        : first;
  } catch (cause) {
    return fail([
      cause instanceof Error ? cause.message : "This file cannot be read.",
    ]);
  }

  const firmware = new Set(
    Object.values(catalog.behaviors).map(
      ({ displayName }) =>
        REFS[normalizeName(displayName)] ?? guessRef(displayName),
    ),
  );
  const problems = checkNames(source, {
    keyCount,
    layerCount: next.layers.length,
    known: firmware,
    built: plain.built,
  });

  const keys: ProposedKey[] = [];
  const later: OwnCode["later"] = [];
  const inside: OwnCode["inside"] = [];
  const renames: Reading["renames"] = [];
  read.layers.forEach((layer, index) => {
    const { bindings, id, name } = next.layers[index];
    if (index < keymap.layers.length && layer.name && layer.name !== name) {
      const shown = name || `Layer ${index + 1}`;
      if (layer.name !== shown)
        renames.push({ layer: index, name: layer.name });
    }
    if (
      layer.inside &&
      !plain.keymap.text.includes(layer.inside.replace(/\s+/g, " "))
    ) {
      inside.push({ layerId: id, text: layer.inside });
    }
    layer.texts.forEach((text, key) => {
      const binding = layer.bindings[key];
      if (!binding) {
        const isKnown = [...(before.absent ?? []), ...plain.later].some(
          (entry) =>
            entry.layerId === id && entry.key === key && entry.text === text,
        );
        if (!isKnown) later.push({ layerId: id, key, text });
        return;
      }
      if (bindings[key] && bindingEquals(bindings[key], binding)) {
        const isTuned = plain.later.some(
          (entry) => entry.layerId === id && entry.key === key,
        );
        if (isTuned) {
          problems.push(
            `Layer ${index}, key ${key} has a timing of its own. Take it away in the panel of the key, under Hold.`,
          );
        }
        return;
      }
      const refusal = pointsAhead(next, binding)
        ? undefined
        : editor.refusal(binding);
      if (refusal) {
        problems.push(
          `Layer ${index}, key ${key}: "${text}" is refused. ${refusal}`,
        );
        return;
      }
      keys.push({
        layer: index,
        key,
        binding: bindingText(binding, catalog, next.layers),
      });
    });
  });
  if (problems.length > 0) return fail(problems);

  const own: OwnCode = {
    ...before,
    head: parts.head,
    conf: conf
      .split("\n")
      .filter((line) => line.trim() && !plain.conf.text.includes(line.trim()))
      .join("\n"),
    later,
    inside,
  };
  return {
    own,
    keys,
    newLayers,
    renames,
    needsBuild: !isSame(own, before),
    problems: [],
  };
}

const pointsAhead = (keymap: Keymap, { param1, param2 }: BehaviorBinding) =>
  keymap.layers.some(
    ({ id }) => isNotYet(id) && (param1 === id || param2 === id),
  );

export const isSame = (left: OwnCode, right: OwnCode) =>
  left.head === right.head &&
  left.conf === right.conf &&
  JSON.stringify(left.later) === JSON.stringify(right.later) &&
  JSON.stringify(left.inside) === JSON.stringify(right.inside);

export interface Edit {
  find: string;
  replace: string;
}

/** The same words, whatever stands between them: rows are padded into columns. */
const loose = (find: string) =>
  new RegExp(
    find
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("\\s+"),
    "g",
  );

/** Changes at a few places instead of the whole file. */
export function applyEdits(
  text: string,
  edits: readonly Edit[],
): { text: string; problems: string[] } {
  const problems: string[] = [];
  let out = text;
  edits.forEach(({ find, replace }, index) => {
    const isExact = Boolean(find) && out.includes(find);
    const count = !find?.trim()
      ? 0
      : isExact
        ? out.split(find).length - 1
        : out.match(loose(find))?.length ?? 0;
    if (count === 1) {
      out = out.replace(isExact ? find : loose(find), () => replace ?? "");
    } else {
      problems.push(
        `Edit ${index + 1}: the text to find is ${count === 0 ? "not in the file" : `there ${count} times, take more of it`}. ${String(find).slice(0, 80)}`,
      );
    }
  });
  return { text: out, problems };
}

/** Puts bindings on keys, by their numbers, in the text of the file. */
export function applyKeys(
  { spots, text }: CodeFile,
  keys: readonly ProposedKey[],
): { text: string; problems: string[] } {
  const problems: string[] = [];
  const lines = text.split("\n");
  const found = keys.flatMap(({ layer, key, binding }) => {
    const spot = spots.find((at) => at.layer === layer && at.key === key);
    if (!spot) {
      problems.push(
        `keys: there is no key ${key} on layer ${layer} in the file. A new layer has to be written in the code.`,
      );
      return [];
    }
    return [{ spot, binding: binding.trim().replace(/^(?!&)/, "&") }];
  });
  // From the right, so that the places to the left stay.
  for (const { binding, spot } of found.sort(
    (left, right) => right.spot.from - left.spot.from,
  )) {
    const line = lines[spot.line];
    lines[spot.line] =
      line.slice(0, spot.from) +
      binding.padEnd(spot.to - spot.from) +
      line.slice(spot.to);
  }
  return { text: lines.join("\n"), problems };
}
