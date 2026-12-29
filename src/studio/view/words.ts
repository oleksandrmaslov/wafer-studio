// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { BehaviorBinding } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { isModifierUsage, legendForUsage } from "../model/computer";
import {
  holdOf,
  readIntent,
  tapOf,
  type Intent,
  type LayerMode,
} from "../model/intent";
import {
  holdName,
  layerName,
  viewIntent,
  type ViewContext,
} from "../model/view";
import type { StudioModel } from "../useStudio";
import type { GestureKind } from "../workshop/gestures";

/** What is new about a key. A tap that stayed is not repeated. */
export function sayChange(
  before: BehaviorBinding | undefined,
  after: BehaviorBinding,
  context: ViewContext,
): string {
  const now = readIntent(after, context.catalog);
  const tap = tapOf(now);
  const same =
    before !== undefined &&
    tap !== undefined &&
    tapOf(readIntent(before, context.catalog)) === tap;
  if (!same) return viewIntent(now, context).title;
  const hold = holdOf(now);
  return hold ? `Hold for ${holdName(hold, context)}` : "No hold";
}

/** One big sentence, one small line under it. */
export interface Words {
  big: string;
  small?: string;
}

export const upperFirst = (text: string) =>
  text.charAt(0).toLocaleUpperCase() + text.slice(1);

/** The name of a key as you would say it: "F", "Backspace", "Number". */
export function shortName(intent: Intent, context: ViewContext): string {
  const tap = tapOf(intent);
  if (tap !== undefined) return legendForUsage(tap, context.computer).name;
  return viewIntent(intent, context).title;
}

/** "F. Hold for Shift." or "F. No hold yet." */
export function sayIntent(intent: Intent, context: ViewContext): string {
  switch (intent.kind) {
    case "press": {
      const { name } = legendForUsage(intent.usage, context.computer);
      if (intent.mode === "next") return `${name}, for the next key.`;
      if (intent.mode === "lock") return `${name}. It stays on.`;
      if (isModifierUsage(intent.usage)) return `${name}, while you hold it.`;
      return `${name}. No hold yet.`;
    }
    case "hold-tap": {
      const { name } = legendForUsage(intent.tap, context.computer);
      return `${name}. Hold for ${holdName(intent.hold, context)}.`;
    }
    case "none":
      return "This key does nothing.";
    case "through":
      return "See-through.";
    case "layer":
    case "action":
      return `${viewIntent(intent, context).title}.`;
  }
}

/** "Done. It is on Number." becomes a big "Done." and a small rest. */
export function split(text: string): Words {
  const at = text.search(/[.!?…] /);
  if (at < 0) return { big: text };
  return { big: text.slice(0, at + 1), small: text.slice(at + 2) };
}

export interface StepName {
  /** What is printed on the key. */
  text?: string;
  /** It has nothing else to say, so the picture says how it works. */
  gesture: GestureKind;
}

const GESTURES: Record<LayerMode, GestureKind> = {
  hold: "hold",
  toggle: "toggle",
  next: "sticky",
  switch: "stay",
};

/** The keys that lead to a layer: Tab, or a key of its own. */
export function stepsTo(
  { reading, context }: StudioModel,
  layerIndex: number,
): StepName[] {
  return (reading.paths[layerIndex] ?? []).map(({ position, mode }) => {
    const tap = tapOf(reading.intents[0][position]);
    return {
      gesture: GESTURES[mode],
      text:
        tap === undefined
          ? undefined
          : legendForUsage(tap, context.computer).text,
    };
  });
}

/**
 * No key leads there. Not always a mistake: two layers together can open a
 * third one, which is set in the firmware, and only some keyboards tell.
 */
export const isUnreachable = (studio: StudioModel) =>
  studio.isReady &&
  studio.at > 0 &&
  stepsTo(studio, studio.at).length === 0 &&
  !studio.togetherOf(studio.at);

/** What the two halves say: the tap, the hold, and how. */
export function sayHalves(intent: Intent, context: ViewContext) {
  const tap = tapOf(intent);
  const hold = holdOf(intent);
  const result: {
    tap: { value?: string; how: string };
    hold: { value?: string; how: string };
  } = {
    tap: { how: "Tap" },
    hold: {
      value: hold && holdName(hold, context),
      how: hold?.kind === "layer" ? "Hold opens it" : "Hold",
    },
  };
  if (tap !== undefined) {
    const legend = legendForUsage(tap, context.computer);
    result.tap.value = legend.char ? legend.text : legend.name;
    if (intent.kind === "press" && intent.mode === "next") {
      result.tap.how = "Tap, for the next key";
    }
    if (intent.kind === "press" && intent.mode === "lock") {
      result.tap.how = "Tap, stays on";
    }
  } else if (intent.kind === "layer" && intent.mode !== "hold") {
    result.tap.value = layerName(context.layers, intent.layerId);
    result.tap.how = {
      toggle: "Tap, on and off",
      next: "Tap, for the next key",
      switch: "Tap, go there",
    }[intent.mode];
  } else if (intent.kind === "through") {
    result.tap.value = "See-through";
  } else if (intent.kind === "action") {
    result.tap.value = viewIntent(intent, context).title;
  }
  return result;
}

/** Commands that open rooms this direction does not have. */
const ELSEWHERE = new Set(["test", "sheet", "versions", "about", "notices"]);

/** The results that lead somewhere here, with their place in the full list. */
export function visibleResults({ results }: StudioModel) {
  return results
    .map((found, index) => ({ found, index }))
    .filter(
      ({ found }) =>
        found.kind !== "command" ||
        !(ELSEWHERE.has(found.command.id) || found.command.disabled),
    );
}

/** "arrows, numbers and symbols" */
export function sayList(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  return items.length > 1
    ? `${items.slice(0, -1).join(", ")} and ${last}`
    : last;
}
