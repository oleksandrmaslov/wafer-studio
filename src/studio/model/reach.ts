// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Keymap } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  charsForUsage,
  isModifierUsage,
  kb,
  legendForUsage,
  type Computer,
} from "./computer";
import { getHidImplicitModifierMask } from "../../behaviors/actionCatalog";
import {
  readIntent,
  tapOf,
  type Catalog,
  type Intent,
  type LayerMode,
} from "./intent";
import { layerName, viewIntent, type ViewContext } from "./view";

export interface Step {
  layerIndex: number;
  position: number;
  mode: LayerMode;
}

export interface Reading {
  /** intents[layer][position], see-through left as see-through. */
  intents: Intent[][];
  /** How to get to each layer from the first one. Undefined: no way in. */
  paths: (Step[] | undefined)[];
  /** For each layer, the layers that are open with it, the top one first. */
  stacks: number[][];
}

/**
 * What really happens at a position.
 *
 * See-through falls to the next layer that is open, not to the next one in the
 * list. Holding Symbol opens Symbol on top of Base, and Number in between stays
 * shut, so nothing of it shows.
 */
export function resolve(
  reading: Pick<Reading, "intents" | "stacks">,
  layerIndex: number,
  position: number,
): { intent: Intent; layerIndex: number } {
  for (const index of reading.stacks[layerIndex] ?? [layerIndex, 0]) {
    const intent = reading.intents[index]?.[position];
    if (intent && intent.kind !== "through") {
      return { intent, layerIndex: index };
    }
  }
  return { intent: { kind: "none" }, layerIndex: 0 };
}

/** The layers that are open once you are on a layer, the top one first. */
function openLayers(
  layerIndex: number,
  path: Step[] | undefined,
  indexOf: (step: Step) => number,
): number[] {
  let held: number[] = [];
  let kept: number[] = [];
  for (const step of path ?? []) {
    const target = indexOf(step);
    if (step.mode === "hold" || step.mode === "next") held.push(target);
    else {
      // The hold on the way there is let go again.
      held = [];
      kept = step.mode === "switch" ? [target] : [...kept, target];
    }
  }
  return [...new Set([layerIndex, ...held, ...kept, 0])].sort(
    (left, right) => right - left,
  );
}

export function read(
  keymap: Keymap,
  catalog: Catalog,
  /** Keys of the layout in use. What is behind them has no key to press. */
  keyCount?: number,
): Reading {
  const intents = keymap.layers.map((layer) =>
    layer.bindings
      .slice(0, keyCount)
      .map((binding) => readIntent(binding, catalog)),
  );
  const indexOf = (layerId: number) =>
    keymap.layers.findIndex(({ id }) => id === layerId);

  const paths: (Step[] | undefined)[] = keymap.layers.map((_, index) =>
    index === 0 ? [] : undefined,
  );
  const queue = [0];
  while (queue.length > 0) {
    const layerIndex = queue.shift() as number;
    const path = paths[layerIndex] as Step[];
    intents[layerIndex].forEach((intent, position) => {
      const target =
        intent.kind === "layer"
          ? { id: intent.layerId, mode: intent.mode }
          : intent.kind === "hold-tap" && intent.hold.kind === "layer"
            ? { id: intent.hold.layerId, mode: "hold" as const }
            : undefined;
      if (!target) return;
      const next = indexOf(target.id);
      if (next < 0 || paths[next]) return;
      paths[next] = [...path, { layerIndex, position, mode: target.mode }];
      queue.push(next);
    });
  }
  const targetOf = ({ layerIndex, position }: Step) => {
    const intent = intents[layerIndex][position];
    if (intent.kind === "layer") return indexOf(intent.layerId);
    return intent.kind === "hold-tap" && intent.hold.kind === "layer"
      ? indexOf(intent.hold.layerId)
      : 0;
  };
  const stacks = paths.map((path, index) => openLayers(index, path, targetOf));
  return { intents, paths, stacks };
}

export interface Place {
  layerIndex: number;
  position: number;
  /** Where the character sits on that key: alone, with Shift, with AltGr. */
  with?: "shift" | "altgr";
  title: string;
  score: number;
}

const AS_HOLD_PENALTY = 3;

/** Where is it? Characters first, then names, on every layer. */
export function findOnKeyboard(
  query: string,
  reading: Reading,
  context: ViewContext,
): Place[] {
  const raw = query.trim();
  if (!raw) return [];
  const needle = raw.toLocaleLowerCase();
  const single = [...raw].length === 1;
  const places: Place[] = [];

  reading.intents.forEach((layer, layerIndex) => {
    if (!reading.paths[layerIndex]) return;
    const depth = (reading.paths[layerIndex]?.length ?? 0) * 2;
    layer.forEach((intent, position) => {
      if (intent.kind === "through" || intent.kind === "none") return;
      const { title } = viewIntent(intent, context);
      const tap = tapOf(intent);
      if (tap !== undefined) {
        const level = charsForUsage(tap, context.computer).find(
          ({ char }) => char === raw || char === needle,
        );
        if (level) {
          places.push({
            layerIndex,
            position,
            with: level.with,
            title,
            score: depth + (level.with ? 1 : 0),
          });
          return;
        }
      }
      if (single) return;
      const names = [title.toLocaleLowerCase()];
      if (tap !== undefined) {
        names.push(
          legendForUsage(tap, context.computer).name.toLocaleLowerCase(),
        );
      }
      const hit = names.find((name) => name.includes(needle));
      if (hit) {
        const holdOnly =
          intent.kind === "hold-tap" && !names[1]?.includes(needle);
        places.push({
          layerIndex,
          position,
          title,
          score:
            10 +
            depth +
            (hit.startsWith(needle) ? 0 : 4) +
            (holdOnly ? AS_HOLD_PENALTY : 0),
        });
      }
    });
  });

  return places.sort((left, right) => left.score - right.score).slice(0, 12);
}

export type FixId = "place" | "hold" | "show" | "reach";

export interface Finding {
  id: string;
  title: string;
  detail: string;
  fix?:
    | { kind: "place"; usage: number; label: string }
    | { kind: "place-action"; behaviorId: number; label: string }
    | { kind: "show"; layerIndex: number; position?: number };
}

/** Things people notice only when they are already typing somewhere else. */
export function check(
  keymap: Keymap,
  reading: Reading,
  catalog: Catalog,
  computer: Computer,
): Finding[] {
  const findings: Finding[] = [];
  const { layers } = keymap;
  const live = reading.intents.filter((_, index) => reading.paths[index]);

  layers.forEach((layer, index) => {
    if (reading.paths[index]) return;
    findings.push({
      id: `reach:${layer.id}`,
      title: `Studio finds no key for ${layerName(layers, layer.id)}`,
      detail:
        "A combo, a tap dance, a macro or two layers together may open it, and Studio can't see those. If nothing does, give it to a key as its hold.",
      fix: { kind: "show", layerIndex: index },
    });
  });

  layers.forEach((layer, index) => {
    const path = reading.paths[index];
    const last = path?.[path.length - 1];
    if (!last || last.mode === "hold" || last.mode === "next") return;
    const out = layer.bindings.some((_, position) => {
      const { intent } = resolve(reading, index, position);
      return (
        intent.kind === "layer" &&
        ((intent.mode === "toggle" && intent.layerId === layer.id) ||
          (intent.mode === "switch" && intent.layerId !== layer.id))
      );
    });
    if (!out) {
      findings.push({
        id: `stuck:${layer.id}`,
        title: `${layerName(layers, layer.id)} has no way back`,
        detail: "It stays on until the keyboard restarts.",
        fix: { kind: "show", layerIndex: index },
      });
    }
  });

  const usages = new Set<number>();
  for (const layer of live) {
    for (const intent of layer) {
      const tap = tapOf(intent);
      if (tap !== undefined && getHidImplicitModifierMask(tap) === 0) {
        usages.add(tap);
      }
      if (intent.kind === "hold-tap" && intent.hold.kind === "modifier") {
        usages.add(intent.hold.usage);
      }
    }
  }
  const essentials: number[][] = [
    [kb(0x28), kb(0x58)],
    [kb(0x2a)],
    [kb(0x29)],
    [kb(0x2b)],
    [kb(0x2c)],
    [kb(0xe1), kb(0xe5)],
    [kb(0xe0), kb(0xe4)],
    [kb(0xe3), kb(0xe7)],
    [kb(0xe2), kb(0xe6)],
  ];
  // A number pad or a few extra keys next to another keyboard miss nothing.
  const letters = Array.from({ length: 26 }, (_, index) => kb(0x04 + index));
  const isForTyping =
    letters.filter((usage) => usages.has(usage)).length >= letters.length / 2;
  for (const group of isForTyping ? essentials : []) {
    if (group.some((usage) => usages.has(usage))) continue;
    const { name } = legendForUsage(group[0], computer);
    findings.push({
      id: `missing:${group[0]}`,
      title: `No key sends ${name}`,
      detail: isModifierUsage(group[0])
        ? "It can share a key: put it under the hold of a letter."
        : "Studio can't see combos, so ignore this if you have one for it.",
      fix: { kind: "place", usage: group[0], label: name },
    });
  }

  if (catalog.unlock !== undefined) {
    const has = live.some((layer) =>
      layer.some(
        (intent) =>
          intent.kind === "action" && intent.behaviorId === catalog.unlock,
      ),
    );
    if (!has) {
      findings.push({
        id: "unlock",
        title: "No key unlocks Studio",
        detail:
          "Without one, or a combo for it, you can't edit this keyboard again after it locks.",
        fix: {
          kind: "place-action",
          behaviorId: catalog.unlock,
          label: "Unlock Studio",
        },
      });
    }
  }
  return findings;
}
