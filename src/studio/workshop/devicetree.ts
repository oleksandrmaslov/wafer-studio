// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Computer } from "../model/computer";
import { keyName } from "../model/keymapFile";
import {
  isBehavior,
  missing,
  nameOf,
  usageForText,
  type Doing,
  type Encoder,
  type Half,
  type HoldTap,
  type Macro,
  type Mod,
  type Recipe,
  type Words,
} from "./model";

/**
 * Recipes in ZMK's own words. Checked against the bindings in ZMK's
 * `app/dts/bindings` with Zephyr's own reader, see `proto/workshop`.
 */

// ---- Names ---------------------------------------------------------------------

/**
 * Every name ZMK's `behaviors.dtsi` already uses, as a label or as a node. A
 * second node with one of them would silently change ZMK's own behavior.
 */
const TAKEN: ReadonlySet<string> = new Set(
  `bl bcklight bt bluetooth caps_word ext_power extpower gresc grave_escape kp
  key_press key_repeat kt key_toggle lt layer_tap macro_tap macro_press
  macro_release macro_tap_time macro_wait_time macro_pause_for_release
  macro_param_1to1 macro_param_1to2 macro_param_2to1 macro_param_2to2 mt mod_tap
  mo momentary_layer mkp mouse_key_press mkp_input_listener mmv mouse_move
  mmv_input_listener msc mouse_scroll msc_input_listener none out outputs
  sys_reset sysreset bootloader bootload rgb_ug inc_dec_cp inc_dec_kp
  enc_key_press soft_off z_so_off sk sticky_key sl sticky_layer studio_unlock to
  to_layer tog toggle_layer trans transparent`.split(/\s+/),
);

const CYRILLIC: Readonly<Record<string, string>> = Object.fromEntries(
  Array.from("абвгдеёжзийклмнопрстуфхцчшщъыьэюяіїєґ").map((letter, index) => [
    letter,
    "a b v g d e yo zh z i y k l m n o p r s t u f h ts ch sh sch  y  e yu ya i yi ye g".split(
      " ",
    )[index],
  ]),
);

/** A name a person typed, as a name a compiler takes: `sign_off`. */
export function nodeFrom(name: string, fallback: string): string {
  const plain = Array.from(name.toLowerCase())
    .map((char) => CYRILLIC[char] ?? char)
    .join("")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    // The Devicetree specification allows 31 characters, and a hand or a
    // number may still come after it.
    .slice(0, 22)
    .replace(/_+$/, "");
  if (!plain) return fallback;
  return /^[a-z]/.test(plain) ? plain : `${fallback}_${plain}`;
}

/** One recipe can become several nodes, and none of them may be there twice. */
function namesOf(recipe: Recipe, base: string): string[] {
  if (recipe.kind === "hold-tap") {
    return [base, `${base}_left`, `${base}_right`];
  }
  if (recipe.kind === "encoder") {
    return [base, ...Object.keys(recipe.turns).map((id) => `${base}_on_${id}`)];
  }
  return [base];
}

/** Gives every recipe a name nobody else has. The ones already out stay. */
export function withNodes(recipes: Recipe[], words: Words): Recipe[] {
  const used = new Set(TAKEN);
  const claim = (recipe: Recipe, base: string) =>
    namesOf(recipe, base).forEach((name) => used.add(name));
  for (const recipe of recipes) {
    if (recipe.isSent && recipe.node) claim(recipe, recipe.node);
  }
  return recipes.map((recipe) => {
    if (recipe.isSent && recipe.node) return recipe;
    const base = nodeFrom(nameOf(recipe, words), FALLBACK[recipe.kind]);
    let own = base;
    for (
      let next = 2;
      namesOf(recipe, own).some((name) => used.has(name));
      next += 1
    ) {
      own = `${base}_${next}`;
    }
    claim(recipe, own);
    return own === recipe.node ? recipe : { ...recipe, node: own };
  });
}

const FALLBACK: Readonly<Record<Recipe["kind"], string>> = {
  macro: "my_macro",
  combo: "combo",
  "tap-dance": "taps",
  "mod-morph": "morph",
  "hold-tap": "hold",
  conditional: "layers",
  encoder: "knob",
  sticky: "sticky",
};

// ---- Bindings ----------------------------------------------------------------------

const LAYER_REFS = { hold: "mo", toggle: "tog", next: "sl", switch: "to" };
const PRESS_REFS = { normal: "kp", next: "sk", lock: "kt" };

export interface WriteOptions {
  /**
   * The number of a layer in the file. ZMK numbers them as they stand there.
   * Studio's id is that number for the file the firmware was built from, so
   * only a file with another order has to say something else.
   */
  layerNumber?: (layerId: number) => number;
}

interface Writer {
  words: Words;
  recipes: readonly Recipe[];
  layer: (layerId: number) => number;
  /** Small macros that are only there because a hold-tap cannot take more. */
  helpers: Map<string, string>;
  /** Names that Studio had to guess. */
  guessed: Set<string>;
}

const node = (recipe: Recipe) => recipe.node ?? FALLBACK[recipe.kind];

function binding(doing: Doing, writer: Writer): string {
  switch (doing.kind) {
    case "key":
      return `&${PRESS_REFS[doing.mode]} ${keyName(doing.usage)}`;
    case "layer":
      return `&${LAYER_REFS[doing.mode]} ${writer.layer(doing.layerId)}`;
    case "mouse":
      return `&mkp ${doing.button}`;
    case "scroll":
      return `&msc SCRL_${doing.way}`;
    case "own":
      if (doing.isGuess) writer.guessed.add(doing.text.split(" ")[0]);
      return doing.text;
    case "made": {
      const made = writer.recipes.find(({ id }) => id === doing.recipeId);
      if (!made) return "&none";
      if (made.kind !== "hold-tap") return `&${node(made)}`;
      return [
        `&${node(made)}`,
        halfOf(made.hold, writer).value ?? "0",
        halfOf(made.tap, writer).value ?? "0",
      ].join(" ");
    }
    case "nothing":
      return "&none";
  }
}

/**
 * A hold-tap takes two behaviors without their values and hands one value to
 * each. What needs two values, or is already complete, goes into a macro that
 * presses when it is pressed and lets go when it is let go.
 */
function halfOf(half: Half, writer: Writer): { ref: string; value?: string } {
  if (half.kind === "key") return { ref: "&kp" };
  if (half.kind === "layer") return { ref: "&mo" };
  if (!half.doing) return { ref: "&none", value: "0" };
  const text = binding(half.doing, writer);
  const [ref, ...values] = text.split(/\s+(?![^(]*\))/);
  if (values.length < 2) return { ref, value: values[0] ?? "0" };
  let name = writer.helpers.get(text);
  if (!name) {
    name = `${nodeFrom(text.replace(/^&\w+ /, ""), "my")}_helper`;
    writer.helpers.set(text, name);
  }
  return { ref: `&${name}`, value: "0" };
}

/** What stands on a key that uses it, for those who write the file by hand. */
export function onAKey(recipe: Recipe, words: Words): string | undefined {
  if (!isBehavior(recipe)) return undefined;
  const name = `&${node(recipe)}`;
  if (recipe.kind === "sticky") {
    return `${name} ${recipe.what === "key" ? "LSHFT" : "1"}`;
  }
  if (recipe.kind !== "hold-tap") return name;
  const writer = makeWriter([recipe], words, {});
  const values = [
    halfOf(recipe.hold, writer).value ??
      (recipe.hold.kind === "layer" ? "1" : "LSHFT"),
    halfOf(recipe.tap, writer).value ?? "F",
  ].join(" ");
  return recipe.others.kind === "other-hand"
    ? `${name}_left ${values}`
    : `${name} ${values}`;
}

// ---- Nodes ----------------------------------------------------------------------------

type Place = "behaviors" | "macros" | "combos" | "conditional_layers";
interface Node {
  place: Place;
  lines: string[];
}

const quote = (text: string) =>
  `"${text.replace(/[\\"]/g, "\\$&").replace(/\s+/g, " ")}"`;
const cell = (value: number | string) => `<${value}>`;

function block(head: string, lines: (string | undefined | false)[]): string[] {
  return [
    `${head} {`,
    ...lines.flatMap((line) => (line ? [`    ${line}`] : [])),
    "};",
  ];
}

const MOD_NAMES: Readonly<Record<Mod, string>> = {
  shift: "MOD_LSFT|MOD_RSFT",
  ctrl: "MOD_LCTL|MOD_RCTL",
  alt: "MOD_LALT|MOD_RALT",
  gui: "MOD_LGUI|MOD_RGUI",
};

/** Groups of one kind share a line, as in ZMK's own examples. */
function listLines(name: string, groups: string[]): string[] {
  if (groups.length === 1) return [`${name} = <${groups[0]}>;`];
  return [
    name,
    ...groups.map(
      (group, index) => `    ${index === 0 ? "=" : ","} <${group}>`,
    ),
    "    ;",
  ];
}

type Mode = "tap" | "press" | "release";

export interface MacroPlan {
  groups: string[];
  /** Entries in the devicetree list. ZMK takes 256 at most. */
  entries: number;
  /** Places it needs in ZMK's queue: a tap takes two. */
  queued: number;
}

export function planMacro(
  macro: Macro,
  computer: Computer,
  write: (doing: Doing) => string,
): MacroPlan {
  const actions: { mode: Mode; text: string; pause?: number }[] = [];
  const cuts = new Set<number>();
  for (const step of macro.steps) {
    switch (step.kind) {
      case "text":
        for (const char of step.text) {
          const usage = usageForText(char, computer);
          if (usage === undefined) continue;
          actions.push({ mode: "tap", text: `&kp ${keyName(usage)}` });
        }
        break;
      case "wait": {
        // ZMK waits after a step for as long as was set before that step. So a
        // pause belongs to the step in front of it. With none, an empty one.
        const last = actions[actions.length - 1];
        if (last && !cuts.has(actions.length)) {
          last.pause = (last.pause ?? 0) + step.ms;
        } else actions.push({ mode: "tap", text: "&none", pause: step.ms });
        break;
      }
      case "let-go":
        cuts.add(actions.length);
        break;
      default:
        if (step.doing) {
          actions.push({ mode: step.kind, text: write(step.doing) });
        }
    }
  }

  const groups: string[] = [];
  let entries = 0;
  let open: string[] = [];
  const close = () => {
    if (open.length > 0) groups.push(open.join(" "));
    open = [];
  };
  const alone = (text: string) => {
    close();
    groups.push(text);
    entries += 1;
  };
  let mode: Mode = "tap";
  actions.forEach(({ mode: next, text, pause }, index) => {
    if (cuts.has(index)) alone("&macro_pause_for_release");
    if (pause !== undefined) alone(`&macro_wait_time ${pause}`);
    if (next !== mode) {
      close();
      open.push(`&macro_${next}`);
      entries += 1;
      mode = next;
    }
    open.push(text);
    entries += 1;
    if (pause !== undefined) alone(`&macro_wait_time ${macro.waitMs}`);
  });
  close();
  if (cuts.has(actions.length)) alone("&macro_pause_for_release");
  return {
    groups,
    entries,
    queued: actions.reduce(
      (sum, action) => sum + (action.mode === "tap" ? 2 : 1),
      0,
    ),
  };
}

/** The scroll wheel needs one step of 16 ms at 70 a second to move by one. */
const NOTCH: Readonly<Record<string, string>> = {
  SCRL_UP: "MOVE_Y(70)",
  SCRL_DOWN: "MOVE_Y(-70)",
  SCRL_LEFT: "MOVE_X(-70)",
  SCRL_RIGHT: "MOVE_X(70)",
};

function holdTapNodes(recipe: HoldTap, writer: Writer): Node[] {
  const name = nameOf(recipe, writer.words);
  const refs = [recipe.hold, recipe.tap].map(
    (half) => halfOf(half, writer).ref,
  );
  const make = (
    label: string,
    title: string,
    positions: number[] | undefined,
  ): Node => ({
    place: "behaviors",
    lines: block(`${label}: ${label}`, [
      'compatible = "zmk,behavior-hold-tap";',
      `display-name = ${quote(title)};`,
      "#binding-cells = <2>;",
      `bindings = <${refs[0]}>, <${refs[1]}>;`,
      `flavor = "${recipe.flavor}";`,
      `tapping-term-ms = ${cell(recipe.termMs)};`,
      recipe.quickTapMs !== undefined &&
        `quick-tap-ms = ${cell(recipe.quickTapMs)};`,
      recipe.idleMs !== undefined &&
        `require-prior-idle-ms = ${cell(recipe.idleMs)};`,
      positions && `hold-trigger-key-positions = <${positions.join(" ")}>;`,
      positions && recipe.onRelease && "hold-trigger-on-release;",
      recipe.retroTap && "retro-tap;",
      recipe.isEager && "hold-while-undecided;",
    ]),
  });
  const { others, hands } = recipe;
  if (others.kind === "other-hand" && hands) {
    // Named after the hand the key is on. What counts is the other one.
    return [
      make(`${node(recipe)}_left`, `${name}, left`, hands.right),
      make(`${node(recipe)}_right`, `${name}, right`, hands.left),
    ];
  }
  return [
    make(
      node(recipe),
      name,
      others.kind === "these" ? sorted(others.positions) : undefined,
    ),
  ];
}

const sorted = (values: number[]) => [...values].sort((a, b) => a - b);

function nodesFor(recipe: Recipe, writer: Writer): Node[] {
  const name = quote(nameOf(recipe, writer.words));
  const label = node(recipe);
  const write = (doing: Doing | undefined) =>
    doing ? binding(doing, writer) : "&none";
  switch (recipe.kind) {
    case "macro":
      return [
        {
          place: "macros",
          lines: block(`${label}: ${label}`, [
            'compatible = "zmk,behavior-macro";',
            `display-name = ${name};`,
            "#binding-cells = <0>;",
            `wait-ms = ${cell(recipe.waitMs)};`,
            `tap-ms = ${cell(recipe.tapMs)};`,
            ...listLines(
              "bindings",
              planMacro(recipe, writer.words.context.computer, write).groups,
            ),
          ]),
        },
      ];
    case "combo":
      return [
        {
          place: "combos",
          lines: block(/^combo/.test(label) ? label : `combo_${label}`, [
            `key-positions = <${sorted(recipe.positions).join(" ")}>;`,
            `bindings = <${write(recipe.doing)}>;`,
            `timeout-ms = ${cell(recipe.timeoutMs)};`,
            recipe.layerIds.length > 0 &&
              `layers = <${sorted(recipe.layerIds.map(writer.layer)).join(" ")}>;`,
            recipe.idleMs !== undefined &&
              `require-prior-idle-ms = ${cell(recipe.idleMs)};`,
            recipe.slowRelease && "slow-release;",
          ]),
        },
      ];
    case "tap-dance":
      return [
        {
          place: "behaviors",
          lines: block(`${label}: ${label}`, [
            'compatible = "zmk,behavior-tap-dance";',
            `display-name = ${name};`,
            "#binding-cells = <0>;",
            `tapping-term-ms = ${cell(recipe.termMs)};`,
            `bindings = ${recipe.taps.map((doing) => `<${write(doing)}>`).join(", ")};`,
          ]),
        },
      ];
    case "mod-morph": {
      const mods = `<(${(["shift", "ctrl", "alt", "gui"] as const)
        .filter((mod) => recipe.mods.includes(mod))
        .map((mod) => MOD_NAMES[mod])
        .join("|")})>`;
      return [
        {
          place: "behaviors",
          lines: block(`${label}: ${label}`, [
            'compatible = "zmk,behavior-mod-morph";',
            `display-name = ${name};`,
            "#binding-cells = <0>;",
            `bindings = <${write(recipe.plain)}>, <${write(recipe.other)}>;`,
            `mods = ${mods};`,
            recipe.keepMods && `keep-mods = ${mods};`,
          ]),
        },
      ];
    }
    case "hold-tap":
      return holdTapNodes(recipe, writer);
    case "conditional":
      return [
        {
          place: "conditional_layers",
          lines: block(label, [
            `if-layers = <${sorted(recipe.whileIds.map(writer.layer)).join(" ")}>;`,
            `then-layer = ${cell(writer.layer(recipe.openId ?? 0))};`,
          ]),
        },
      ];
    case "encoder":
      return Object.entries(recipe.turns).map(([layerId, { left, right }]) => {
        const texts = [right, left].map((doing) => write(doing));
        const isScroll = texts.some((text) => text.startsWith("&msc "));
        const [clockwise, back] = texts.map((text) =>
          text.replace(
            /^&msc (\w+)$/,
            (_, way: string) => `&msc ${NOTCH[way]}`,
          ),
        );
        const own = turnNode(recipe, writer.layer(Number(layerId)));
        return {
          place: "behaviors",
          lines: block(`${own}: ${own}`, [
            'compatible = "zmk,behavior-sensor-rotate";',
            "#sensor-binding-cells = <0>;",
            // Clockwise comes first.
            `bindings = <${clockwise}>, <${back}>;`,
            isScroll && "tap-ms = <20>;",
          ]),
        };
      });
    case "sticky":
      return [
        {
          place: "behaviors",
          lines: block(`${label}: ${label}`, [
            'compatible = "zmk,behavior-sticky-key";',
            `display-name = ${name};`,
            "#binding-cells = <1>;",
            `bindings = <${recipe.what === "key" ? "&kp" : "&mo"}>;`,
            `release-after-ms = ${cell(recipe.releaseAfterMs)};`,
            recipe.quickRelease && "quick-release;",
            recipe.isLazy && "lazy;",
            // ZMK's own sticky key has it, and a second Shift needs it.
            recipe.what === "key" && "ignore-modifiers;",
          ]),
        },
      ];
  }
}

const turnNode = (recipe: Recipe, layer: number) =>
  `${node(recipe)}_on_${layer}`;

// ---- The whole thing ---------------------------------------------------------------------

export interface Devicetree {
  /** Ready to paste above the keymap. Empty when nothing is complete. */
  text: string;
  /** Only what goes between the lines, for a file that has its own head. */
  includes: string[];
  /** The `/ { ... };` part without the includes. */
  nodes: string;
  /**
   * What a layer needs for its knobs, by layer id. It has to stand inside that
   * layer, so it cannot be part of the block.
   */
  sensors: ReadonlyMap<number, string>;
  /** Lines for the `.conf` file. */
  conf: string[];
  /** Names to check, because the firmware does not tell them. */
  guessed: string[];
  /** Things a person should know before the build. */
  notes: string[];
  /** The recipes that are in it. */
  ids: string[];
}

const HEADERS: readonly [RegExp, string][] = [
  [/\bBT_[A-Z]/, "bt.h"],
  [/\bOUT_[A-Z]/, "outputs.h"],
  [/\b([LRM]CLK|MB[1-5]|SCRL_[A-Z]|MOVE_[A-Z])/, "pointing.h"],
  [/\bRGB_[A-Z]/, "rgb.h"],
  [/\bBL_[A-Z]/, "backlight.h"],
  [/\bEP_[A-Z]/, "ext_power.h"],
];

const makeWriter = (
  recipes: readonly Recipe[],
  words: Words,
  { layerNumber = (id) => id }: WriteOptions,
): Writer => ({
  words,
  recipes,
  layer: layerNumber,
  helpers: new Map(),
  guessed: new Set(),
});

/** All recipes that are complete, each with what it needs from the others. */
export function writeDevicetree(
  recipes: readonly Recipe[],
  words: Words,
  options: WriteOptions = {},
): Devicetree {
  const all = words.recipes;
  const ready = recipes.filter((recipe) => !missing(recipe, words));
  const writer = makeWriter(all, words, options);
  const nodes = ready.flatMap((recipe) => nodesFor(recipe, writer));
  for (const [text, name] of writer.helpers) {
    nodes.push({
      place: "macros",
      lines: block(`${name}: ${name}`, [
        'compatible = "zmk,behavior-macro";',
        `display-name = ${quote(`Part: ${text.slice(1)}`)};`,
        "#binding-cells = <0>;",
        "wait-ms = <0>;",
        ...listLines("bindings", [
          `&macro_press ${text}`,
          "&macro_pause_for_release",
          `&macro_release ${text}`,
        ]),
      ]),
    });
  }

  const sensors = sensorLines(ready, writer);
  const parents: [Place, string?][] = [
    ["behaviors"],
    ["macros"],
    ["combos", "zmk,combos"],
    ["conditional_layers", "zmk,conditional-layers"],
  ];
  const filled = parents.flatMap(([place, compatible]) => {
    const own = nodes.filter((entry) => entry.place === place);
    if (own.length === 0) return [];
    const lines = own.flatMap(({ lines: body }, index) =>
      index === 0 ? body : ["", ...body],
    );
    return [
      block(place, [])
        .slice(0, 1)
        .concat(
          compatible ? [`    compatible = "${compatible}";`, ""] : [],
          lines.map((line) => (line ? `    ${line}` : "")),
          "};",
        ),
    ];
  });
  const body =
    filled.length === 0
      ? ""
      : [
          "/ {",
          ...filled
            .flatMap((lines, index) => (index === 0 ? lines : ["", ...lines]))
            .map((line) => (line ? `    ${line}` : "")),
          "};",
        ].join("\n");

  // The keys that use it need the same names.
  const used = [
    body,
    ...ready.map((recipe) => onAKey(recipe, words) ?? ""),
  ].join("\n");
  const includes =
    body === ""
      ? []
      : [
          "#include <dt-bindings/zmk/keys.h>",
          ...HEADERS.filter(([test]) => test.test(used)).map(
            ([, file]) => `#include <dt-bindings/zmk/${file}>`,
          ),
        ];

  return {
    text: body && `${includes.join("\n")}\n\n${body}\n`,
    includes,
    nodes: body,
    sensors,
    conf: confFor(ready, body, writer),
    guessed: [...writer.guessed],
    notes: notesFor(ready, writer),
    ids: ready.map(({ id }) => id),
  };
}

const knobsOf = (recipes: readonly Recipe[]) =>
  recipes.filter((recipe): recipe is Encoder => recipe.kind === "encoder");

function sensorLines(
  ready: readonly Recipe[],
  writer: Writer,
): ReadonlyMap<number, string> {
  const knobs = knobsOf(ready);
  const layerIds = [
    ...new Set(knobs.flatMap(({ turns }) => Object.keys(turns).map(Number))),
  ].sort((a, b) => writer.layer(a) - writer.layer(b));
  const lines = new Map<number, string>();
  for (const layerId of layerIds) {
    const last = Math.max(
      ...knobs.filter(({ turns }) => turns[layerId]).map(({ knob }) => knob),
    );
    const refs = Array.from({ length: last + 1 }, (_, index) => {
      const own = knobs.find(
        ({ knob, turns }) => knob === index && turns[layerId],
      );
      if (own) return `&${turnNode(own, writer.layer(layerId))}`;
      // The list has no holes. A knob without a job here keeps the one it has
      // on the lowest layer, which is what it would do anyway.
      const under = knobs.find(({ knob }) => knob === index);
      const below = under && layerIds.find((id) => under.turns[id]);
      return under && below !== undefined
        ? `&${turnNode(under, writer.layer(below))}`
        : undefined;
    });
    lines.set(
      layerId,
      `sensor-bindings = <${refs.map((ref) => ref ?? "&inc_dec_kp C_VOL_UP C_VOL_DN").join(" ")}>;`,
    );
  }
  return lines;
}

/** ZMK's queue has 64 places. A long text needs more, or letters get lost. */
const QUEUE = 64;

function confFor(
  ready: readonly Recipe[],
  body: string,
  { words }: Writer,
): string[] {
  const lines: string[] = [];
  if (/&(mkp|msc|mmv) /.test(body)) lines.push("CONFIG_ZMK_POINTING=y");
  const most = Math.max(
    0,
    ...ready.map((recipe) =>
      recipe.kind === "macro"
        ? planMacro(recipe, words.context.computer, () => "").queued
        : 0,
    ),
  );
  if (most > QUEUE) {
    const size = 2 ** Math.ceil(Math.log2(most + 16));
    lines.push(`CONFIG_ZMK_BEHAVIORS_QUEUE_SIZE=${size}`);
  }
  if (ready.some(({ kind }) => kind === "encoder")) {
    lines.push("CONFIG_EC11=y", "CONFIG_EC11_TRIGGER_GLOBAL_THREAD=y");
  }
  return lines;
}

export const MOST_ENTRIES = 256;

function notesFor(ready: readonly Recipe[], { words }: Writer): string[] {
  const notes: string[] = [];
  for (const recipe of ready) {
    if (
      recipe.kind === "macro" &&
      planMacro(recipe, words.context.computer, () => "").entries > MOST_ENTRIES
    ) {
      notes.push(
        `${nameOf(recipe, words)} is too long. ZMK takes ${MOST_ENTRIES} steps in one macro.`,
      );
    }
  }
  const knobs = knobsOf(ready).map(({ knob }) => knob);
  const hole = Array.from(
    { length: Math.max(0, ...knobs) },
    (_, at) => at,
  ).find((at) => !knobs.includes(at));
  if (hole !== undefined) {
    notes.push(
      `Knob ${hole + 1} is not built here, so it gets the volume. Put in what it does today.`,
    );
  }
  return notes;
}
