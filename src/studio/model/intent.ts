// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorParameterValueDescription,
  GetBehaviorDetailsResponse,
} from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import type { BehaviorBinding } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  isCanonicalKeyPress,
  normalizeName,
} from "../../behaviors/behaviorKinds";
import { isModifierUsage } from "./computer";

/**
 * A key does something when you tap it and something when you hold it.
 *
 * That is the whole model on screen. ZMK has a separate behavior for each
 * combination (Key Press, Mod-Tap, Layer-Tap, Momentary Layer), and picking the
 * right one is work the person should not have to do. Studio takes the tap and
 * the hold and finds the behavior for them.
 */
export type LayerMode = "hold" | "toggle" | "next" | "switch";
export type PressMode = "normal" | "next" | "lock";

export type Hold =
  | { kind: "modifier"; usage: number }
  | { kind: "layer"; layerId: number };

export type Intent =
  | { kind: "press"; usage: number; mode: PressMode }
  | { kind: "hold-tap"; hold: Hold; tap: number; behaviorId: number }
  | { kind: "layer"; layerId: number; mode: LayerMode }
  | { kind: "through" }
  | { kind: "none" }
  | { kind: "action"; behaviorId: number; param1: number; param2: number };

export type BehaviorMap = Readonly<Record<number, GetBehaviorDetailsResponse>>;

export interface Catalog {
  behaviors: BehaviorMap;
  press?: number;
  pressNext?: number;
  pressLock?: number;
  layer: Partial<Record<LayerMode, number>>;
  through?: number;
  none?: number;
  modTaps: number[];
  layerTaps: number[];
  bluetooth?: number;
  output?: number;
  unlock?: number;
  softOff?: number;
  /** Everything that is not covered by the wells and tabs above. */
  others: number[];
  /**
   * What the file calls the behaviors that somebody made, by the name that the
   * keyboard says. Only known when there is a file.
   */
  refs?: ReadonlyMap<string, string>;
}

const takes = (
  values: BehaviorParameterValueDescription[],
  what: "hidUsage" | "layerId",
) => values.some((value) => value[what] !== undefined);

export function buildCatalog(behaviors: BehaviorMap): Catalog {
  const catalog: Catalog = {
    behaviors,
    layer: {},
    modTaps: [],
    layerTaps: [],
    others: [],
  };

  for (const behavior of Object.values(behaviors)) {
    const name = normalizeName(behavior.displayName);
    const { id, metadata } = behavior;
    const first = metadata[0];
    const oneLayer =
      first &&
      takes(first.param1, "layerId") &&
      !takes(first.param2, "hidUsage");
    const twoKeys = metadata.some(
      ({ param1, param2 }) =>
        takes(param1, "hidUsage") && takes(param2, "hidUsage"),
    );
    const layerAndKey = metadata.some(
      ({ param1, param2 }) =>
        takes(param1, "layerId") && takes(param2, "hidUsage"),
    );

    if (isCanonicalKeyPress(behavior)) catalog.press ??= id;
    else if (name === "sticky key") catalog.pressNext ??= id;
    else if (name === "key toggle") catalog.pressLock ??= id;
    else if (name.includes("transparent")) catalog.through ??= id;
    else if (name === "none") catalog.none ??= id;
    else if (layerAndKey) catalog.layerTaps.push(id);
    else if (twoKeys) catalog.modTaps.push(id);
    else if (oneLayer && name.includes("momentary")) catalog.layer.hold ??= id;
    else if (oneLayer && name.includes("toggle")) catalog.layer.toggle ??= id;
    else if (oneLayer && name.includes("sticky")) catalog.layer.next ??= id;
    else if (oneLayer && name.startsWith("to ")) catalog.layer.switch ??= id;
    else if (name === "bluetooth") catalog.bluetooth ??= id;
    else if (name.includes("output")) catalog.output ??= id;
    else if (name === "studio unlock") {
      catalog.unlock ??= id;
      catalog.others.push(id);
    } else {
      if (name.includes("soft off")) catalog.softOff ??= id;
      catalog.others.push(id);
    }
  }

  // The stock behavior first, a person's own variants after it.
  const stockFirst = (stock: string) => (left: number, right: number) =>
    Number(normalizeName(behaviors[right].displayName) === stock) -
    Number(normalizeName(behaviors[left].displayName) === stock);
  catalog.modTaps.sort(stockFirst("mod tap"));
  catalog.layerTaps.sort(stockFirst("layer tap"));
  catalog.others.sort((left, right) =>
    behaviors[left].displayName.localeCompare(behaviors[right].displayName),
  );
  return catalog;
}

export function readIntent(binding: BehaviorBinding, catalog: Catalog): Intent {
  const { behaviorId, param1, param2 } = binding;
  if (behaviorId === catalog.press) {
    return { kind: "press", usage: param1, mode: "normal" };
  }
  if (behaviorId === catalog.pressNext) {
    return { kind: "press", usage: param1, mode: "next" };
  }
  if (behaviorId === catalog.pressLock) {
    return { kind: "press", usage: param1, mode: "lock" };
  }
  if (behaviorId === catalog.through) return { kind: "through" };
  if (behaviorId === catalog.none) return { kind: "none" };
  // A new layer has nothing on its keys, not even &trans. ZMK then goes on to the
  // layer below (zmk_behavior_invoke_binding() in app/src/behavior.c).
  if (behaviorId === 0 && !catalog.behaviors[0]) return { kind: "through" };
  if (catalog.modTaps.includes(behaviorId)) {
    return {
      kind: "hold-tap",
      hold: { kind: "modifier", usage: param1 },
      tap: param2,
      behaviorId,
    };
  }
  if (catalog.layerTaps.includes(behaviorId)) {
    return {
      kind: "hold-tap",
      hold: { kind: "layer", layerId: param1 },
      tap: param2,
      behaviorId,
    };
  }
  for (const mode of ["hold", "toggle", "next", "switch"] as const) {
    if (behaviorId === catalog.layer[mode]) {
      return { kind: "layer", layerId: param1, mode };
    }
  }
  return { kind: "action", behaviorId, param1, param2 };
}

/** The binding for an intent, or undefined when this firmware cannot do it. */
export function writeIntent(
  intent: Intent,
  catalog: Catalog,
): BehaviorBinding | undefined {
  const bind = (id: number | undefined, param1 = 0, param2 = 0) =>
    id === undefined ? undefined : { behaviorId: id, param1, param2 };

  switch (intent.kind) {
    case "press":
      return bind(
        intent.mode === "next"
          ? catalog.pressNext
          : intent.mode === "lock"
            ? catalog.pressLock
            : catalog.press,
        intent.usage >>> 0,
      );
    case "hold-tap":
      return intent.hold.kind === "layer"
        ? bind(
            catalog.layerTaps.includes(intent.behaviorId)
              ? intent.behaviorId
              : catalog.layerTaps[0],
            intent.hold.layerId,
            intent.tap >>> 0,
          )
        : bind(
            catalog.modTaps.includes(intent.behaviorId)
              ? intent.behaviorId
              : catalog.modTaps[0],
            intent.hold.usage >>> 0,
            intent.tap >>> 0,
          );
    case "layer":
      return bind(catalog.layer[intent.mode], intent.layerId);
    case "through":
      return bind(catalog.through);
    case "none":
      return bind(catalog.none);
    case "action":
      return bind(intent.behaviorId, intent.param1, intent.param2);
  }
}

export function tapOf(intent: Intent): number | undefined {
  if (intent.kind === "press") return intent.usage;
  if (intent.kind === "hold-tap") return intent.tap;
  return undefined;
}

export function holdOf(intent: Intent): Hold | undefined {
  if (intent.kind === "hold-tap") return intent.hold;
  if (intent.kind === "layer" && intent.mode === "hold") {
    return { kind: "layer", layerId: intent.layerId };
  }
  return undefined;
}

/** A new tap keeps the hold that is already there. */
export function withTap(intent: Intent, usage: number): Intent {
  const hold = holdOf(intent);
  if (hold && !isModifierUsage(usage)) {
    return {
      kind: "hold-tap",
      hold,
      tap: usage,
      behaviorId: intent.kind === "hold-tap" ? intent.behaviorId : -1,
    };
  }
  // What was a sticky key stays one, only with another key.
  return {
    kind: "press",
    usage,
    mode: intent.kind === "press" ? intent.mode : "normal",
  };
}

/** A new hold keeps the tap that is already there. No hold leaves the tap. */
export function withHold(intent: Intent, hold: Hold | undefined): Intent {
  const tap = tapOf(intent);
  const usable = tap !== undefined && !isModifierUsage(tap) ? tap : undefined;
  if (!hold) {
    if (usable !== undefined) {
      return { kind: "press", usage: usable, mode: "normal" };
    }
    return intent.kind === "layer" ? { kind: "through" } : intent;
  }
  if (usable !== undefined) {
    return {
      kind: "hold-tap",
      hold,
      tap: usable,
      behaviorId: intent.kind === "hold-tap" ? intent.behaviorId : -1,
    };
  }
  return hold.kind === "layer"
    ? { kind: "layer", layerId: hold.layerId, mode: "hold" }
    : { kind: "press", usage: hold.usage, mode: "normal" };
}

export function sameHold(left: Hold | undefined, right: Hold | undefined) {
  if (!left || !right) return left === right;
  if (left.kind === "layer") {
    return right.kind === "layer" && left.layerId === right.layerId;
  }
  return right.kind === "modifier" && left.usage === right.usage;
}
