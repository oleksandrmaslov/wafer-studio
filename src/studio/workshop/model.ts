// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { BoardShape } from "../geometry";
import {
  isModifierUsage,
  legendForUsage,
  usageForChar,
  type Computer,
} from "../model/computer";
import type { LayerMode, PressMode } from "../model/intent";
import { layerName, type ViewContext } from "../model/view";
import type { GestureKind } from "./gestures";
import { shortcutName } from "./shortcuts";

/**
 * What ZMK can do and Studio cannot switch on by itself: it has to be written
 * into the `.keymap` file and built once. A recipe is one such thing, as the
 * person means it. `devicetree.ts` turns it into the words ZMK wants.
 */

// ---- What something does -----------------------------------------------------

/**
 * Any ordinary binding. Layers are kept by their id, which is their number in
 * the `.keymap` file the firmware was built from. A behavior of the firmware is
 * kept as written text, because its id is only good until the next build.
 */
export type Doing =
  | { kind: "key"; usage: number; mode: PressMode }
  | { kind: "layer"; layerId: number; mode: LayerMode }
  | { kind: "mouse"; button: MouseButton }
  | { kind: "scroll"; way: ScrollWay }
  | { kind: "own"; text: string; label: string; isGuess?: boolean }
  | { kind: "made"; recipeId: string }
  | { kind: "nothing" };

export type MouseButton = "LCLK" | "RCLK" | "MCLK" | "MB4" | "MB5";
export type ScrollWay = "UP" | "DOWN" | "LEFT" | "RIGHT";

export const MOUSE_WORDS: Readonly<Record<MouseButton, string>> = {
  LCLK: "Left click",
  RCLK: "Right click",
  MCLK: "Middle click",
  MB4: "Back button",
  MB5: "Forward button",
};
export const SCROLL_WORDS: Readonly<Record<ScrollWay, string>> = {
  UP: "Scroll up",
  DOWN: "Scroll down",
  LEFT: "Scroll left",
  RIGHT: "Scroll right",
};

// ---- Recipes -------------------------------------------------------------------

interface Base {
  id: string;
  /** What Studio and the list call it. */
  name: string;
  /**
   * The name in the file. ZMK knows a behavior by it, and keys that use it are
   * lost when it changes. So it follows the name only until the code has been
   * copied for the first time, and stays from then on.
   */
  node?: string;
  isSent?: boolean;
  /** The code as it was copied, to see whether it has changed since. */
  sentText?: string;
}

export type Step = { id: string } & (
  | { kind: "tap" | "press" | "release"; doing?: Doing }
  | { kind: "wait"; ms: number }
  | { kind: "text"; text: string }
  /** What comes after happens when you let go of the key. */
  | { kind: "let-go" }
);
export type StepKind = Step["kind"];

export interface Macro extends Base {
  kind: "macro";
  steps: Step[];
  /** Between two steps. */
  waitMs: number;
  /** How long a tapped key is down. */
  tapMs: number;
}

export interface Combo extends Base {
  kind: "combo";
  positions: number[];
  doing?: Doing;
  timeoutMs: number;
  /** Empty means all of them. */
  layerIds: number[];
  /** Not while you type. */
  idleMs?: number;
  slowRelease: boolean;
}

export interface TapDance extends Base {
  kind: "tap-dance";
  taps: (Doing | undefined)[];
  termMs: number;
}

export type Mod = "shift" | "ctrl" | "alt" | "gui";
export const MODS: readonly { id: Mod; usage: number }[] = [
  { id: "shift", usage: 0x700e1 },
  { id: "ctrl", usage: 0x700e0 },
  { id: "alt", usage: 0x700e2 },
  { id: "gui", usage: 0x700e3 },
];

export interface ModMorph extends Base {
  kind: "mod-morph";
  plain?: Doing;
  other?: Doing;
  mods: Mod[];
  /** The computer still sees the modifier. */
  keepMods: boolean;
}

export type Flavor =
  | "hold-preferred"
  | "balanced"
  | "tap-preferred"
  | "tap-unless-interrupted";

/** The most useful one first. */
export const FLAVORS: readonly Flavor[] = [
  "balanced",
  "hold-preferred",
  "tap-preferred",
  "tap-unless-interrupted",
];

/** One side of a hold-tap: chosen later on each key, or always the same. */
export type Half =
  | { kind: "key" }
  | { kind: "layer" }
  | { kind: "doing"; doing?: Doing };

export type Others =
  | { kind: "any" }
  /** Makes two behaviors, one for each hand. */
  | { kind: "other-hand" }
  | { kind: "these"; positions: number[] };

export interface HoldTap extends Base {
  kind: "hold-tap";
  hold: Half;
  tap: Half;
  flavor: Flavor;
  termMs: number;
  quickTapMs?: number;
  idleMs?: number;
  /** Which other keys can turn it into a hold. */
  others: Others;
  /** Looks at the other key when it goes up, so holds can be combined. */
  onRelease: boolean;
  retroTap: boolean;
  /** The hold starts at once and is taken back for a tap. */
  isEager: boolean;
  /** The keys of each hand, taken from the shape of the keyboard. */
  hands?: Hands;
}

export interface Hands {
  left: number[];
  right: number[];
}

export interface Conditional extends Base {
  kind: "conditional";
  whileIds: number[];
  openId?: number;
}

export interface Turn {
  left?: Doing;
  right?: Doing;
}

export interface Encoder extends Base {
  kind: "encoder";
  /** Which knob, from 0, in the order the keyboard lists them. */
  knob: number;
  /** By layer id. */
  turns: Record<number, Turn>;
}

export interface Sticky extends Base {
  kind: "sticky";
  what: "key" | "layer";
  releaseAfterMs: number;
  quickRelease: boolean;
  /** Pressed only just before the next key. */
  isLazy: boolean;
}

export type Recipe =
  | Macro
  | Combo
  | TapDance
  | ModMorph
  | HoldTap
  | Conditional
  | Encoder
  | Sticky;
export type RecipeKind = Recipe["kind"];

// ---- The list of what can be built ------------------------------------------------

export type StartId = RecipeKind | "home-row";

export interface Start {
  id: StartId;
  title: string;
  text: string;
  /** What ZMK calls it. */
  zmk: string;
  gesture: GestureKind;
}

export const STARTS: readonly Start[] = [
  {
    id: "combo",
    title: "Two keys together",
    text: "Press them at once for something else.",
    zmk: "combo",
    gesture: "combo",
  },
  {
    id: "macro",
    title: "A row of keys in one go",
    text: "One press types a text or a sequence.",
    zmk: "macro",
    gesture: "macro",
  },
  {
    id: "tap-dance",
    title: "One, two or three taps",
    text: "Each number of taps does its own thing.",
    zmk: "tap dance",
    gesture: "tap-dance",
  },
  {
    id: "mod-morph",
    title: "Different with Shift",
    text: "The same key does something else with it.",
    zmk: "mod-morph",
    gesture: "morph",
  },
  {
    id: "home-row",
    title: "Shift and Ctrl on your letters",
    text: "Hold them, and typing still stays typing.",
    zmk: "home row mods",
    gesture: "tap-hold",
  },
  {
    id: "hold-tap",
    title: "When a hold counts as a hold",
    text: "Your own timing for tap and hold.",
    zmk: "hold-tap",
    gesture: "timing",
  },
  {
    id: "conditional",
    title: "Two layers open a third",
    text: "While both are on, another one opens.",
    zmk: "conditional layers",
    gesture: "overlap",
  },
  {
    id: "encoder",
    title: "Turn a knob",
    text: "Left and right, on every layer.",
    zmk: "encoder",
    gesture: "knob",
  },
  {
    id: "sticky",
    title: "Shift that waits for the next key",
    text: "How long it waits, and when it lets go.",
    zmk: "sticky key",
    gesture: "sticky",
  },
];

export const startOf = (recipe: Recipe): Start =>
  STARTS.find(
    ({ id }) => id === (isHomeRow(recipe) ? "home-row" : recipe.kind),
  )!;

const isHomeRow = (recipe: Recipe) =>
  recipe.kind === "hold-tap" && recipe.others.kind === "other-hand";

let count = 0;
/** Unique enough for one keyboard, and works where crypto is not allowed. */
export const newId = () =>
  `${Date.now().toString(36)}${(count++).toString(36)}`;

/** Which keys lie on which side of the middle. */
export function handsOf(shape: BoardShape): Hands {
  const middle = shape.bounds.x + shape.bounds.width / 2;
  const hands: Hands = { left: [], right: [] };
  shape.keys.forEach(({ cx }, position) =>
    (cx < middle ? hands.left : hands.right).push(position),
  );
  return hands;
}

export function newRecipe(
  start: StartId,
  shape: BoardShape,
  layerIds: number[],
): Recipe {
  const id = newId();
  switch (start) {
    case "macro":
      return {
        id,
        name: "",
        kind: "macro",
        steps: [{ id: newId(), kind: "text", text: "" }],
        waitMs: 15,
        tapMs: 30,
      };
    case "combo":
      return {
        id,
        name: "",
        kind: "combo",
        positions: [],
        timeoutMs: 50,
        layerIds: [],
        slowRelease: false,
      };
    case "tap-dance":
      return {
        id,
        name: "",
        kind: "tap-dance",
        taps: [undefined, undefined],
        termMs: 200,
      };
    case "mod-morph":
      return {
        id,
        name: "",
        kind: "mod-morph",
        mods: ["shift"],
        keepMods: false,
      };
    // ZMK's own example of "timeless" home row mods, with its numbers.
    case "home-row":
      return {
        id,
        name: "Home row",
        kind: "hold-tap",
        hold: { kind: "key" },
        tap: { kind: "key" },
        flavor: "balanced",
        termMs: 280,
        quickTapMs: 175,
        idleMs: 150,
        others: { kind: "other-hand" },
        hands: handsOf(shape),
        onRelease: true,
        retroTap: false,
        isEager: false,
      };
    case "hold-tap":
      return {
        id,
        name: "",
        kind: "hold-tap",
        hold: { kind: "key" },
        tap: { kind: "key" },
        flavor: "balanced",
        termMs: 200,
        others: { kind: "any" },
        hands: handsOf(shape),
        onRelease: false,
        retroTap: false,
        isEager: false,
      };
    case "conditional":
      return { id, name: "", kind: "conditional", whileIds: [] };
    case "encoder":
      return {
        id,
        name: "",
        kind: "encoder",
        knob: 0,
        turns: { [layerIds[0] ?? 0]: {} },
      };
    case "sticky":
      return {
        id,
        name: "",
        kind: "sticky",
        what: "key",
        releaseAfterMs: 1000,
        quickRelease: false,
        isLazy: false,
      };
  }
}

// ---- Saying it ---------------------------------------------------------------------

export interface Words {
  context: ViewContext;
  recipes: readonly Recipe[];
  /** What a key says on the first layer. */
  keyLabel: (position: number) => string;
}

export function sayDoing(doing: Doing | undefined, words: Words): string {
  if (!doing) return "";
  const { computer, layers } = words.context;
  switch (doing.kind) {
    case "key": {
      const name =
        shortcutName(doing.usage, computer) ??
        legendForUsage(doing.usage, computer).name;
      if (doing.mode === "next") return `${name} for the next key`;
      if (doing.mode === "lock") return `${name}, stays down`;
      return name;
    }
    case "layer": {
      const name = layerName(layers, doing.layerId);
      return {
        hold: `${name} while held`,
        toggle: `${name} on and off`,
        next: `${name} for the next key`,
        switch: `Go to ${name}`,
      }[doing.mode];
    }
    case "mouse":
      return MOUSE_WORDS[doing.button];
    case "scroll":
      return SCROLL_WORDS[doing.way];
    case "own":
      return doing.label;
    case "made": {
      const made = words.recipes.find(({ id }) => id === doing.recipeId);
      return made ? nameOf(made, words) : "Something you removed";
    }
    case "nothing":
      return "Nothing";
  }
}

const some = (parts: string[], most = 3) =>
  parts.length > most
    ? `${parts.slice(0, most).join(", ")} and ${parts.length - most} more`
    : parts.join(", ");

/** What it does, in one line, for the list. */
export function sayRecipe(recipe: Recipe, words: Words): string {
  const say = (doing: Doing | undefined) => sayDoing(doing, words) || "?";
  const { layers } = words.context;
  switch (recipe.kind) {
    case "macro": {
      const parts = recipe.steps.flatMap((step): string[] => {
        if (step.kind === "text") return step.text ? [`“${step.text}”`] : [];
        if (step.kind === "wait" || step.kind === "let-go") return [];
        return step.doing ? [say(step.doing)] : [];
      });
      return some(parts) || "Nothing yet";
    }
    case "combo":
      return `${recipe.positions.map(words.keyLabel).join(" + ") || "No keys"}: ${say(recipe.doing)}`;
    case "tap-dance":
      return recipe.taps
        .map((doing, index) => `${index + 1}: ${say(doing)}`)
        .join(", ");
    case "mod-morph":
      return `${say(recipe.plain)}, with ${saysMods(recipe.mods, words.context.computer, "or")}: ${say(recipe.other)}`;
    case "hold-tap":
      return `${FLAVOR_WORDS[recipe.flavor].short}, ${recipe.termMs} ms`;
    case "conditional":
      return `${recipe.whileIds.map((id) => layerName(layers, id)).join(" + ") || "?"} opens ${recipe.openId === undefined ? "?" : layerName(layers, recipe.openId)}`;
    case "encoder": {
      const [first] = Object.values(recipe.turns);
      return `Left: ${say(first?.left)}, right: ${say(first?.right)}`;
    }
    case "sticky":
      return `Waits ${recipe.releaseAfterMs / 1000} s${recipe.quickRelease ? ", lets go at once" : ""}`;
  }
}

export function saysMods(
  mods: readonly Mod[],
  computer: Computer,
  glue = "or",
): string {
  return MODS.filter(({ id }) => mods.includes(id))
    .map(({ usage }) => legendForUsage(usage, computer).name)
    .join(` ${glue} `);
}

/** A name for those who do not want to think of one. */
export function autoName(recipe: Recipe, words: Words): string {
  const say = (doing: Doing | undefined) => sayDoing(doing, words);
  switch (recipe.kind) {
    case "macro": {
      const step = recipe.steps.find(
        (entry) =>
          (entry.kind === "text" && entry.text.trim()) ||
          ("doing" in entry && entry.doing),
      );
      if (step?.kind === "text")
        return `Type ${step.text.trim().slice(0, 12).trim()}`;
      return step && "doing" in step ? `Row from ${say(step.doing)}` : "Macro";
    }
    case "combo": {
      const keys = recipe.positions.map(words.keyLabel).join(" ");
      return keys ? `${keys} together` : "Two keys";
    }
    case "tap-dance":
      return recipe.taps[0] ? `Taps from ${say(recipe.taps[0])}` : "Taps";
    case "mod-morph":
      return recipe.plain && recipe.other
        ? `${say(recipe.plain)} or ${say(recipe.other)}`
        : "Different with Shift";
    case "hold-tap":
      return "My hold";
    case "conditional":
      return recipe.openId === undefined
        ? "Third layer"
        : `Opens ${layerName(words.context.layers, recipe.openId)}`;
    case "encoder":
      return `Knob ${recipe.knob + 1}`;
    case "sticky":
      return recipe.what === "key" ? "Patient Shift" : "Patient layer";
  }
}

export const nameOf = (recipe: Recipe, words: Words) =>
  recipe.name.trim() || autoName(recipe, words).slice(0, 28).trim();

export const FLAVOR_WORDS: Readonly<
  Record<Flavor, { title: string; text: string; short: string }>
> = {
  balanced: {
    title: "After a whole tap of another key",
    text: "Good for letters. Fast typing stays typing.",
    short: "After a whole tap of another key",
  },
  "hold-preferred": {
    title: "As soon as another key goes down",
    text: "Quick, for keys you rarely type, like Esc.",
    short: "As soon as another key goes down",
  },
  "tap-preferred": {
    title: "Only when you hold it long enough",
    text: "Other keys do not matter. Good for layers.",
    short: "Only when held long enough",
  },
  "tap-unless-interrupted": {
    title: "Only with another key, and in time",
    text: "Held alone, it is still a tap.",
    short: "Only with another key",
  },
};

// ---- Is it complete ------------------------------------------------------------------

/** Everything a recipe needs from others, so that none can contain itself. */
export function uses(
  recipe: Recipe,
  recipes: readonly Recipe[],
  seen = new Set<string>(),
): ReadonlySet<string> {
  for (const doing of doingsOf(recipe)) {
    if (doing?.kind !== "made" || seen.has(doing.recipeId)) continue;
    seen.add(doing.recipeId);
    const next = recipes.find(({ id }) => id === doing.recipeId);
    if (next) uses(next, recipes, seen);
  }
  return seen;
}

export function doingsOf(recipe: Recipe): (Doing | undefined)[] {
  switch (recipe.kind) {
    case "macro":
      return recipe.steps.flatMap((step) =>
        "doing" in step ? [step.doing] : [],
      );
    case "combo":
      return [recipe.doing];
    case "tap-dance":
      return recipe.taps;
    case "mod-morph":
      return [recipe.plain, recipe.other];
    case "hold-tap":
      return [recipe.hold, recipe.tap].flatMap((half) =>
        half.kind === "doing" ? [half.doing] : [],
      );
    case "encoder":
      return Object.values(recipe.turns).flatMap(({ left, right }) => [
        left,
        right,
      ]);
    case "conditional":
    case "sticky":
      return [];
  }
}

/** Can something else use it? Combos, knobs and layers have no name to call. */
export function canBeUsed(recipe: Recipe): boolean {
  if (recipe.kind === "hold-tap") {
    return (
      recipe.others.kind !== "other-hand" &&
      recipe.hold.kind === "doing" &&
      recipe.tap.kind === "doing"
    );
  }
  return ["macro", "tap-dance", "mod-morph"].includes(recipe.kind);
}

/** Does it become a behavior that Studio can put on a key? */
export const isBehavior = ({ kind }: Recipe) =>
  !["combo", "conditional", "encoder"].includes(kind);

/** The first thing that is still missing, as something to do. */
export function missing(recipe: Recipe, words: Words): string | undefined {
  const { recipes } = words;
  const { computer, layers } = words.context;
  const lost = doingsOf(recipe).some(
    (doing) =>
      doing?.kind === "made" &&
      !recipes.some(({ id }) => id === doing.recipeId),
  );
  if (lost) return "Something it used is gone. Choose again.";
  switch (recipe.kind) {
    case "macro": {
      const real = recipe.steps.filter(
        (step) =>
          (step.kind === "text" && step.text) ||
          step.kind === "tap" ||
          step.kind === "press" ||
          step.kind === "release",
      );
      if (real.length === 0) return "Write a text or add a key.";
      if (real.some((step) => "doing" in step && !step.doing)) {
        return "Choose what each step does.";
      }
      const bad = recipe.steps.flatMap((step) =>
        step.kind === "text" ? charsWithoutKey(step.text, computer) : [],
      );
      if (bad.length > 0) {
        return `No key types ${[...new Set(bad)].slice(0, 5).join(" ")} on this computer.`;
      }
      return undefined;
    }
    case "combo":
      if (recipe.positions.length < 2) {
        return recipe.positions.length === 1
          ? "Pick one more key on the keyboard."
          : "Pick two keys on the keyboard.";
      }
      return recipe.doing ? undefined : "Choose what they do together.";
    case "tap-dance": {
      const at = recipe.taps.findIndex((doing) => !doing);
      if (at < 0) return undefined;
      return `Choose what ${["one tap does", "two taps do", "three taps do", "four taps do"][at]}.`;
    }
    case "mod-morph":
      if (!recipe.plain) return "Choose what the key normally does.";
      if (recipe.mods.length === 0)
        return "Choose Shift or another key to hold.";
      return recipe.other
        ? undefined
        : `Choose what it does with ${saysMods(recipe.mods, computer)}.`;
    case "hold-tap":
      if (recipe.hold.kind === "doing" && !recipe.hold.doing) {
        return "Choose what the hold does.";
      }
      if (recipe.tap.kind === "doing" && !recipe.tap.doing) {
        return "Choose what the tap does.";
      }
      if (
        recipe.others.kind === "these" &&
        recipe.others.positions.length === 0
      )
        return "Pick the keys that count.";
      return undefined;
    case "conditional":
      if (recipe.whileIds.length < 2) return "Choose two layers.";
      if (recipe.openId === undefined) return "Choose the layer that opens.";
      return undefined;
    case "encoder": {
      const turns = Object.entries(recipe.turns);
      if (turns.length === 0) return "Choose a layer.";
      const open = turns.find(([, { left, right }]) => !left || !right);
      return open
        ? `Choose both ways on ${layerName(layers, Number(open[0]))}.`
        : undefined;
    }
    case "sticky":
      return undefined;
  }
}

/** Nothing has been filled in, so nothing is lost when it is left. */
export function isUntouched(recipe: Recipe): boolean {
  if (recipe.name.trim() && recipe.name !== "Home row") return false;
  switch (recipe.kind) {
    case "macro":
      return recipe.steps.every(
        (step) =>
          (step.kind === "text" && !step.text) ||
          ("doing" in step && !step.doing),
      );
    case "combo":
      return recipe.positions.length === 0 && !recipe.doing;
    case "conditional":
      return recipe.whileIds.length === 0 && recipe.openId === undefined;
    case "tap-dance":
    case "mod-morph":
    case "encoder":
      return doingsOf(recipe).every((doing) => !doing);
    case "hold-tap":
    case "sticky":
      return false;
  }
}

// ---- Text to keys -----------------------------------------------------------------------

const EXTRA: Readonly<Record<string, number>> = {
  " ": 0x7002c,
  "\n": 0x70028,
  "\t": 0x7002b,
};

export function usageForText(char: string, computer: Computer) {
  return EXTRA[char] ?? usageForChar(char, computer);
}

export const charsWithoutKey = (text: string, computer: Computer) =>
  Array.from(text).filter((char) => usageForText(char, computer) === undefined);

/** A tap on Shift alone does nothing. It has to stay down. */
export const isHeldKey = (doing: Doing | undefined) =>
  (doing?.kind === "key" &&
    doing.mode === "normal" &&
    isModifierUsage(doing.usage)) ||
  (doing?.kind === "layer" && doing.mode === "hold");

// ---- Kept in this browser, per keyboard ----------------------------------------------------

const slot = (serial: string | undefined) =>
  `wafer.workshop.${serial ?? "any"}`;
const KINDS = new Set<string>(STARTS.map(({ id }) => id));

export function readRecipes(serial: string | undefined): Recipe[] {
  try {
    const raw = localStorage.getItem(slot(serial));
    const data = raw ? (JSON.parse(raw) as { recipes?: Recipe[] }) : undefined;
    return (data?.recipes ?? []).filter(({ kind }) => KINDS.has(kind));
  } catch {
    return [];
  }
}

/** Whoever shows the files wants to know when something is built. */
const listeners = new Set<() => void>();
let changes = 0;
export const countRecipeChanges = () => changes;
export function onRecipeChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function storeRecipes(serial: string | undefined, recipes: Recipe[]) {
  try {
    if (recipes.length === 0) localStorage.removeItem(slot(serial));
    else {
      localStorage.setItem(
        slot(serial),
        JSON.stringify({ version: 1, recipes }),
      );
    }
  } catch {
    // Private window. It lives until the tab is closed.
  }
  changes += 1;
  listeners.forEach((listener) => listener());
}
