// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Keymap } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { legendForUsage } from "../model/computer";
import { readIntent, sameHold, type Catalog, type Hold } from "../model/intent";
import { bindingText } from "../model/keymapFile";
import { calculate, everyNode, textOf, type Node } from "../model/keymapSource";
import { layerName, type ViewContext } from "../model/view";
import {
  FLAVORS,
  UNNAMED,
  type Flavor,
  type Hands,
  type HoldTap,
  type Recipe,
  type Target,
} from "./model";

/*
 * Fine tuning for holds that are on keys already.
 *
 * In ZMK a timing belongs to a behavior, so another timing is another behavior. A
 * tuning is such a behavior and says for whom it is: these keys, everything that
 * holds Shift, or every hold. What a key taps and holds is not kept twice, it
 * stands on the keyboard. The line for the file is made from both, so a key that
 * changes, a layer that moves and an undo never leave a dead name behind.
 */

export interface Spot {
  layerId: number;
  key: number;
}

/** How a hold is told from a tap. */
export type Rules = Pick<
  HoldTap,
  | "flavor"
  | "termMs"
  | "quickTapMs"
  | "idleMs"
  | "others"
  | "onRelease"
  | "retroTap"
  | "isEager"
>;

export type Tuning = HoldTap & { on: Target };
export const isTuning = (recipe: Recipe): recipe is Tuning =>
  recipe.kind === "hold-tap" && recipe.on !== undefined;

/** The most exact one counts. */
const RANK: Readonly<Record<Target["kind"], number>> = {
  keys: 0,
  hold: 1,
  all: 2,
};

export const isSpot = (left: Spot, right: Spot) =>
  left.key === right.key && left.layerId === right.layerId;

/** Shift is Shift, on the left and on the right. */
export const isAlike = (left: Hold, right: Hold) =>
  left.kind === "modifier" && right.kind === "modifier"
    ? (left.usage & 3) === (right.usage & 3)
    : sameHold(left, right);

const isSameKind = ({ hold }: HoldTap, other: Hold) =>
  (hold.kind === "layer") === (other.kind === "layer");

export const isFor = (target: Target, spot: Spot, hold: Hold) =>
  target.kind === "all" ||
  (target.kind === "hold"
    ? isAlike(target.hold, hold)
    : target.keys.some((key) => isSpot(key, spot)));

export const tuningOf = (
  recipes: readonly Recipe[],
  spot: Spot,
  hold: Hold,
): Tuning | undefined =>
  recipes
    .filter(isTuning)
    .filter(
      (recipe) => isSameKind(recipe, hold) && isFor(recipe.on, spot, hold),
    )
    .sort((left, right) => RANK[left.on.kind] - RANK[right.on.kind])[0];

/** What the keyboard calls it once it is there. Two of them with two hands. */
export const namesOf = (recipe: HoldTap): string[] => {
  const name = recipe.name.trim() || UNNAMED;
  return recipe.others.kind === "other-hand"
    ? [`${name}, left`, `${name}, right`]
    : [name];
};

const refOn = (recipe: Tuning, key: number) =>
  recipe.others.kind === "other-hand"
    ? `${recipe.node}_${recipe.hands?.left.includes(key) ? "left" : "right"}`
    : recipe.node ?? "hold";

export const isInFirmware = (recipe: HoldTap, { behaviors }: Catalog) => {
  const names = namesOf(recipe);
  return Object.values(behaviors).some(({ displayName }) =>
    names.includes(displayName),
  );
};

export interface Tuned extends Spot {
  /** What stands on it in the file. */
  text: string;
  name: string;
}

/** The keys that get another hold with the next firmware. */
export function tunedKeys(
  recipes: readonly Recipe[],
  { layers }: Pick<Keymap, "layers">,
  catalog: Catalog,
): Tuned[] {
  if (!recipes.some(isTuning)) return [];
  return layers.flatMap(({ bindings, id: layerId }) =>
    bindings.flatMap((binding, key): Tuned[] => {
      const intent = readIntent(binding, catalog);
      if (intent.kind !== "hold-tap") return [];
      const recipe = tuningOf(recipes, { layerId, key }, intent.hold);
      if (!recipe || isInFirmware(recipe, catalog)) return [];
      const text = bindingText(binding, catalog, layers).replace(
        /^&\w+/,
        `&${refOn(recipe, key)}`,
      );
      return [{ layerId, key, name: recipe.name, text }];
    }),
  );
}

/** "Shift", whichever side. */
export const sayHold = (
  hold: Hold,
  { computer, layers }: Pick<ViewContext, "computer" | "layers">,
) =>
  hold.kind === "layer"
    ? layerName(layers, hold.layerId)
    : legendForUsage(hold.usage, computer).name.replace(/^(Left|Right) /, "");

/** What it is called until somebody finds a better name. */
export function nameFor(
  target: Target,
  isLayer: boolean,
  taps: readonly number[],
  context: Pick<ViewContext, "computer" | "layers">,
): string {
  const tapped = () =>
    taps.map((usage) => legendForUsage(usage, context.computer).name).join(" ");
  const name =
    target.kind === "keys"
      ? `Hold on ${tapped()}`
      : target.kind === "hold"
        ? `Hold for ${sayHold(target.hold, context)}`
        : `Hold for ${isLayer ? "layers" : "modifiers"}`;
  return name.slice(0, 28).trim();
}

/**
 * Writes a timing for these keys. Whatever was more exact for them makes room, so
 * that what you change here is what these keys do.
 */
export function tune(
  before: readonly Recipe[],
  fresh: Tuning,
  spots: readonly Spot[],
  hold: Hold,
): Recipe[] {
  const { on } = fresh;
  const rest = before.flatMap((recipe): Recipe[] => {
    if (recipe.id === fresh.id || !isTuning(recipe)) return [recipe];
    if (!isSameKind(recipe, hold) || RANK[recipe.on.kind] > RANK[on.kind]) {
      return [recipe];
    }
    if (recipe.on.kind === "keys") {
      const keys = recipe.on.keys.filter(
        (key) => !spots.some((spot) => isSpot(spot, key)),
      );
      if (keys.length === recipe.on.keys.length) return [recipe];
      return keys.length > 0 ? [{ ...recipe, on: { kind: "keys", keys } }] : [];
    }
    return spots.some((spot) => isFor(recipe.on, spot, hold)) ? [] : [recipe];
  });
  return rest.some(({ id }) => id === fresh.id)
    ? rest.map((recipe) => (recipe.id === fresh.id ? fresh : recipe))
    : [...rest, fresh];
}

// ---- What a hold does now ------------------------------------------------------------------

/** ZMK's own, from mod_tap.dtsi and layer_tap.dtsi. */
export const STOCK: Readonly<
  Record<string, { termMs: number; flavor: Flavor }>
> = {
  mt: { termMs: 200, flavor: "hold-preferred" },
  lt: { termMs: 200, flavor: "tap-preferred" },
};

export const PLAIN: Rules = {
  flavor: "hold-preferred",
  termMs: 200,
  others: { kind: "any" },
  onRelease: false,
  retroTap: false,
  isEager: false,
};

const numbers = (node: Node, prop: string): number[] =>
  (node.props.get(prop) ?? "")
    .replace(/[<>,]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((cell) => calculate(cell, () => undefined) ?? NaN)
    .filter(Number.isFinite);

/**
 * The timing of a hold as a devicetree has it, later lines over earlier ones.
 * Undefined when nothing in there says anything about it.
 */
export function rulesIn(
  roots: readonly Node[],
  ref: string,
  hands: Hands,
): Rules | undefined {
  const nodes = roots
    .flatMap(everyNode)
    .filter(({ labels, name }) => labels.includes(ref) || name === `&${ref}`);
  if (nodes.length === 0) return undefined;
  const rules: Rules = { ...PLAIN, ...STOCK[ref] };
  for (const node of nodes) {
    const flavor = textOf(node, "flavor");
    const known = FLAVORS.find((entry) => entry === flavor);
    if (known) rules.flavor = known;
    const one = (prop: string) => numbers(node, prop)[0];
    rules.termMs = one("tapping-term-ms") ?? rules.termMs;
    // ZMK writes "never" as -1, and a compiled devicetree that as 0xffffffff.
    const some = (prop: string, before: number | undefined) => {
      const value = one(prop);
      if (value === undefined) return before;
      return value > 0 && value < 2 ** 31 ? value : undefined;
    };
    rules.quickTapMs = some("quick-tap-ms", rules.quickTapMs);
    rules.idleMs = some("require-prior-idle-ms", rules.idleMs);
    const positions = numbers(node, "hold-trigger-key-positions");
    if (positions.length > 0) {
      const is = (hand: number[]) =>
        hand.length === positions.length &&
        hand.every((key) => positions.includes(key));
      rules.others =
        is(hands.left) || is(hands.right)
          ? { kind: "other-hand" }
          : { kind: "these", positions };
    }
    rules.onRelease ||= node.props.has("hold-trigger-on-release");
    rules.retroTap ||= node.props.has("retro-tap");
    rules.isEager ||= node.props.has("hold-while-undecided");
  }
  return rules;
}
