// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useMemo } from "react";
import { holdOf, tapOf } from "../model/intent";
import { bindingText } from "../model/keymapFile";
import { parseTree, preprocess, type Node } from "../model/keymapSource";
import type { StudioModel } from "../useStudio";
import { handsOf } from "./model";
import { useWorkshop } from "./store";
import {
  isAlike,
  namesOf,
  PLAIN,
  rulesIn,
  STOCK,
  tuningOf,
  type Rules,
  type Spot,
} from "./tuning";

const rootOf = (head: string): Node[] => {
  try {
    return head ? [parseTree(preprocess(head).text)] : [];
  } catch {
    // Not readable. Then nothing is known from there.
    return [];
  }
};

/** Everything about the timing of the chosen keys. Undefined when they have none. */
export function useTuning(studio: StudioModel) {
  const { at, catalog, context, firmware, intentAt, layers, own, selected } =
    studio;
  const { recipes, words, change } = useWorkshop(studio);
  const { shape } = studio;
  const hands = useMemo(() => handsOf(shape), [shape]);
  const layer = layers[at];
  const intents = [...selected].map((key) => ({ key, intent: intentAt(key) }));
  const [first] = intents;
  if (!layer || first?.intent.kind !== "hold-tap") return undefined;

  const { hold } = first.intent;
  const holds = intents.map(({ intent }) => holdOf(intent));
  const isOneKind = intents.every(
    ({ intent }) =>
      intent.kind === "hold-tap" && intent.hold.kind === hold.kind,
  );
  if (!isOneKind) return undefined;

  const spots: Spot[] = intents.map(({ key }) => ({ key, layerId: layer.id }));
  const same = holds.every((other) => other && isAlike(hold, other));
  const now = tuningOf(recipes, spots[0], hold);

  /** Without a tuning: what the firmware does, as far as anybody knows. */
  const found = (): { rules: Rules; isGuess: boolean } => {
    const binding = layer.bindings[first.key];
    const name = catalog.behaviors[binding.behaviorId]?.displayName;
    const made = recipes.find(
      (recipe) =>
        recipe.kind === "hold-tap" && namesOf(recipe).includes(name ?? ""),
    );
    if (made?.kind === "hold-tap") return { rules: made, isGuess: false };
    const ref = bindingText(binding, catalog, layers).slice(1).split(" ")[0];
    const told = firmware.tree
      ? rulesIn([firmware.tree.root], ref, hands)
      : rulesIn(rootOf(own.head), ref, hands);
    return {
      rules: told ?? { ...PLAIN, ...STOCK[ref] },
      isGuess: !told,
    };
  };

  return {
    change,
    hands,
    hold,
    layers,
    now,
    recipes,
    same,
    spots,
    taps: intents.flatMap(({ intent }) => tapOf(intent) ?? []),
    words,
    context,
    ...(now ? { rules: now as Rules, isGuess: false } : found()),
  };
}

export type TuningModel = NonNullable<ReturnType<typeof useTuning>>;
