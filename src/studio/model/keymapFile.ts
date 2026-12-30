// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorBinding,
  Keymap,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  getHidBaseUsage,
  getHidImplicitModifierMask,
  withHidImplicitModifiers,
} from "../../behaviors/actionCatalog";
import { normalizeName } from "../../behaviors/behaviorKinds";
import { kb, media } from "./computer";
import { isForKnobs } from "./firmware";
import type { Catalog } from "./intent";
import {
  bindingsOf,
  calculate,
  everyNode,
  parseTree,
  preprocess,
  textOf,
  type Node,
  type Macros,
} from "./keymapSource";
import zmkKeys from "./zmkKeys.json";

/**
 * Reading and writing ZMK's own `.keymap` files.
 *
 * Not a format of Studio's own. A second format would be a second truth, and
 * nobody could say which one is real. This is the file people already keep in
 * their config repository, so an edit made here can go back there.
 */
const SHORT_NAMES: Readonly<Record<number, string>> = {
  ...Object.fromEntries(
    Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (letter, index) => [
      kb(0x04 + index),
      letter,
    ]),
  ),
  ...Object.fromEntries(
    Array.from("1234567890", (digit, index) => [kb(0x1e + index), `N${digit}`]),
  ),
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => [
      kb(0x3a + index),
      `F${index + 1}`,
    ]),
  ),
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => [
      kb(0x68 + index),
      `F${index + 13}`,
    ]),
  ),
  ...Object.fromEntries(
    Array.from({ length: 10 }, (_, index) => [
      kb(0x59 + index),
      `KP_N${(index + 1) % 10}`,
    ]),
  ),
  [kb(0x28)]: "RET",
  [kb(0x29)]: "ESC",
  [kb(0x2a)]: "BSPC",
  [kb(0x2b)]: "TAB",
  [kb(0x2c)]: "SPACE",
  [kb(0x2d)]: "MINUS",
  [kb(0x2e)]: "EQUAL",
  [kb(0x2f)]: "LBKT",
  [kb(0x30)]: "RBKT",
  [kb(0x31)]: "BSLH",
  [kb(0x32)]: "NON_US_HASH",
  [kb(0x33)]: "SEMI",
  [kb(0x34)]: "SQT",
  [kb(0x35)]: "GRAVE",
  [kb(0x36)]: "COMMA",
  [kb(0x37)]: "DOT",
  [kb(0x38)]: "FSLH",
  [kb(0x39)]: "CAPS",
  [kb(0x46)]: "PSCRN",
  [kb(0x47)]: "SLCK",
  [kb(0x48)]: "PAUSE_BREAK",
  [kb(0x49)]: "INS",
  [kb(0x4a)]: "HOME",
  [kb(0x4b)]: "PG_UP",
  [kb(0x4c)]: "DEL",
  [kb(0x4d)]: "END",
  [kb(0x4e)]: "PG_DN",
  [kb(0x4f)]: "RIGHT",
  [kb(0x50)]: "LEFT",
  [kb(0x51)]: "DOWN",
  [kb(0x52)]: "UP",
  [kb(0x53)]: "KP_NUM",
  [kb(0x54)]: "KP_DIVIDE",
  [kb(0x55)]: "KP_MULTIPLY",
  [kb(0x56)]: "KP_MINUS",
  [kb(0x57)]: "KP_PLUS",
  [kb(0x58)]: "KP_ENTER",
  [kb(0x63)]: "KP_DOT",
  [kb(0x64)]: "NON_US_BSLH",
  [kb(0x65)]: "K_APP",
  [kb(0x67)]: "KP_EQUAL",
  [kb(0xe0)]: "LCTRL",
  [kb(0xe1)]: "LSHFT",
  [kb(0xe2)]: "LALT",
  [kb(0xe3)]: "LGUI",
  [kb(0xe4)]: "RCTRL",
  [kb(0xe5)]: "RSHFT",
  [kb(0xe6)]: "RALT",
  [kb(0xe7)]: "RGUI",
  [media(0x6f)]: "C_BRI_UP",
  [media(0x70)]: "C_BRI_DN",
  [media(0x32)]: "C_SLEEP",
  [media(0xb5)]: "C_NEXT",
  [media(0xb6)]: "C_PREV",
  [media(0xb7)]: "C_STOP",
  [media(0xcd)]: "C_PP",
  [media(0xe2)]: "C_MUTE",
  [media(0xe9)]: "C_VOL_UP",
  [media(0xea)]: "C_VOL_DN",
  [media(0x192)]: "C_AL_CALC",
  [media(0x221)]: "C_AC_SEARCH",
  [media(0x223)]: "C_AC_HOME",
  [media(0x224)]: "C_AC_BACK",
  [media(0x225)]: "C_AC_FORWARD",
  [media(0x227)]: "C_AC_REFRESH",
};

const SHIFTED: Readonly<Record<string, string>> = {
  N1: "EXCL",
  N2: "AT",
  N3: "HASH",
  N4: "DLLR",
  N5: "PRCNT",
  N6: "CARET",
  N7: "AMPS",
  N8: "ASTRK",
  N9: "LPAR",
  N0: "RPAR",
  MINUS: "UNDER",
  EQUAL: "PLUS",
  LBKT: "LBRC",
  RBKT: "RBRC",
  BSLH: "PIPE",
  SEMI: "COLON",
  SQT: "DQT",
  GRAVE: "TILDE",
  COMMA: "LT",
  DOT: "GT",
  FSLH: "QMARK",
};

const WRAPPERS = ["LC", "LS", "LA", "LG", "RC", "RS", "RA", "RG"] as const;

/** Every name in keys.h, from ZMK itself. See zmkKeys.json. */
const BY_NAME = new Map<string, number>();
const BY_USAGE = new Map<number, string>();
for (const [table, isOld] of [
  [zmkKeys.names, false],
  [zmkKeys.old, true],
] as const) {
  for (const line of table.split("|")) {
    const [code, ...names] = line.split(" ");
    const usage = Number.parseInt(code, 16);
    for (const name of names) BY_NAME.set(name, usage);
    // Names that ZMK gives up are read, but never written.
    if (!isOld) BY_USAGE.set(usage, names[0]);
  }
}

export function keyName(usage: number): string {
  const mask = getHidImplicitModifierMask(usage);
  const base = getHidBaseUsage(usage);
  const name = SHORT_NAMES[base] ?? BY_USAGE.get(base);
  if (name === undefined) return `0x${(usage >>> 0).toString(16)}`;
  if (mask === 0) return name;
  if (mask === 0x02 && SHIFTED[name]) return SHIFTED[name];
  return WRAPPERS.reduce(
    (inner, wrapper, bit) =>
      mask & (1 << bit) ? `${wrapper}(${inner})` : inner,
    name,
  );
}

export function usageFromName(text: string): number | undefined {
  const usage = calculate(text, (name, args) => {
    if (!args) return BY_NAME.get(name);
    const bit = WRAPPERS.indexOf(name as (typeof WRAPPERS)[number]);
    const inner = args.length === 1 ? usageFromName(args[0]) : undefined;
    if (inner === undefined || bit < 0) return undefined;
    return withHidImplicitModifiers(
      inner,
      getHidImplicitModifierMask(inner) | (1 << bit),
    );
  });
  // A plain number is no key. The page is always part of it.
  return usage !== undefined && usage >= 0x10000 ? usage >>> 0 : undefined;
}

/** Display name of a stock behavior to its name in a keymap file. */
export const REFS: Readonly<Record<string, string>> = {
  "key press": "kp",
  transparent: "trans",
  none: "none",
  "key toggle": "kt",
  "sticky key": "sk",
  "grave/escape": "gresc",
  "momentary layer": "mo",
  "toggle layer": "tog",
  "to layer": "to",
  "sticky layer": "sl",
  bluetooth: "bt",
  "output selection": "out",
  "mod tap": "mt",
  "layer tap": "lt",
  "mouse key press": "mkp",
  underglow: "rgb_ug",
  backlight: "bl",
  "external power": "ext_power",
  reset: "sys_reset",
  bootloader: "bootloader",
  "studio unlock": "studio_unlock",
  "caps word": "caps_word",
  "key repeat": "key_repeat",
  "soft off": "soft_off",
  // These have no display name in ZMK, so it sends the name of the node.
  "z so off": "soft_off",
  "mouse move": "mmv",
  "mouse scroll": "msc",
};

/** Display name of a parameter to its name in a keymap file, per behavior. */
const CONSTANTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  bt: {
    "clear selected profile": "BT_CLR",
    "next profile": "BT_NXT",
    "previous profile": "BT_PRV",
    "clear all profiles": "BT_CLR_ALL",
    "select profile": "BT_SEL",
    "disconnect profile": "BT_DISC",
  },
  out: {
    "toggle outputs": "OUT_TOG",
    "usb output": "OUT_USB",
    "ble output": "OUT_BLE",
    "no output": "OUT_NONE",
  },
  mkp: { mb1: "LCLK", mb2: "RCLK", mb3: "MCLK", mb4: "MB4", mb5: "MB5" },
  rgb_ug: {
    "toggle on/off": "RGB_TOG",
    "turn on": "RGB_ON",
    "turn off": "RGB_OFF",
    "hue up": "RGB_HUI",
    "hue down": "RGB_HUD",
    "saturation up": "RGB_SAI",
    "saturation down": "RGB_SAD",
    "brightness up": "RGB_BRI",
    "brightness down": "RGB_BRD",
    "speed up": "RGB_SPI",
    "speed down": "RGB_SPD",
    "next effect": "RGB_EFF",
    "previous effect": "RGB_EFR",
  },
  bl: {
    "toggle on/off": "BL_TOG",
    "turn on": "BL_ON",
    "turn off": "BL_OFF",
    "increase brightness": "BL_INC",
    "decrease brightness": "BL_DEC",
    "cycle brightness": "BL_CYCLE",
    "set brightness": "BL_SET",
  },
};

/** Their values are not in what the keyboard sends, only in ZMK's headers. */
const FIXED: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  ext_power: { EP_OFF: 0, EP_ON: 1, EP_TOG: 2 },
  mkp: { MB1: 1, MB2: 2, MB3: 4, MB4: 8, MB5: 16, LCLK: 1, RCLK: 2, MCLK: 4 },
};

/** What a file has to include for the values of a behavior. */
const HEADERS: Readonly<Record<string, string>> = {
  bt: "bt",
  out: "outputs",
  rgb_ug: "rgb",
  bl: "backlight",
  ext_power: "ext_power",
  mkp: "pointing",
  mmv: "pointing",
  msc: "pointing",
};

/** What a file has to include for the names in this binding. */
export function headerFor(text: string): string | undefined {
  const name = HEADERS[/^&(\w+)/.exec(text)?.[1] ?? ""];
  return name && `#include <dt-bindings/zmk/${name}.h>`;
}

// ---- Mouse values: two numbers of 16 bit in one, sideways and up or down ------

const pair = (sideways: number, down: number) =>
  (((sideways & 0xffff) << 16) | (down & 0xffff)) >>> 0;
const half = (value: number) => (value << 16) >> 16;
const MOVES = { mmv: ["MOVE", 600, 1], msc: ["SCRL", 10, -1] } as const;
const isMoving = (ref: string): ref is keyof typeof MOVES => ref in MOVES;

/** MOVE_UP and the like. `step` is what the file says one of them is. */
function moves(ref: keyof typeof MOVES, step?: number): Record<string, number> {
  const [word, usual, down] = MOVES[ref];
  const by = step ?? usual;
  return {
    [`${word}_UP`]: pair(0, -by * down),
    [`${word}_DOWN`]: pair(0, by * down),
    [`${word}_LEFT`]: pair(-by, 0),
    [`${word}_RIGHT`]: pair(by, 0),
  };
}

function moveText(ref: keyof typeof MOVES, value: number): string {
  const known = Object.entries(moves(ref)).find(([, move]) => move === value);
  if (known) return known[0];
  const [sideways, down] = [half(value >>> 16), half(value)];
  if (sideways === 0) return `MOVE_Y(${down})`;
  return down === 0 ? `MOVE_X(${sideways})` : `MOVE(${sideways}, ${down})`;
}

export function guessRef(displayName: string): string {
  return displayName
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function nodeName(name: string, index: number): string {
  const safe = guessRef(name);
  if (!/^[a-z]/.test(safe)) return `layer_${index}`;
  return safe.endsWith("_layer") ? safe : `${safe}_layer`;
}

/** Where a key stands in the text, from 0. */
export interface Spot {
  layer: number;
  key: number;
  line: number;
  from: number;
  to: number;
}

export interface KeymapFile {
  text: string;
  spots: Spot[];
  /** Names Studio had to guess because the behavior is the person's own. */
  guessed: string[];
}

/** A binding as it stands in a `.keymap` file: `&mt LSHFT F`. */
export function bindingText(
  { behaviorId, param1, param2 }: BehaviorBinding,
  catalog: Catalog,
  layers: Keymap["layers"],
  onGuess?: (ref: string) => void,
): string {
  const behavior = catalog.behaviors[behaviorId];
  if (!behavior) return behaviorId === 0 ? "&trans" : "&none";
  const name = normalizeName(behavior.displayName);
  let ref: string | undefined =
    catalog.refs?.get(behavior.displayName) ?? REFS[name];
  if (!ref) {
    ref = guessRef(behavior.displayName);
    onGuess?.(ref);
  }
  if (isMoving(ref)) return `&${ref} ${moveText(ref, param1)}`;
  const fixed = Object.entries(FIXED[ref] ?? {}).find(
    ([, value]) => value === param1,
  );
  if (behavior.metadata.length === 0 && fixed) return `&${ref} ${fixed[0]}`;
  const parts = [`&${ref}`];
  const set =
    behavior.metadata.find(({ param1: values }) =>
      values.some((value) => value.constant === param1),
    ) ?? behavior.metadata[0];
  const value = (
    raw: number,
    values: NonNullable<typeof set>["param1"] | undefined,
  ): string | undefined => {
    if (!values || values.length === 0) return undefined;
    const constant = values.find((entry) => entry.constant === raw);
    if (constant) {
      return CONSTANTS[ref]?.[normalizeName(constant.name)] ?? String(raw);
    }
    if (values.some((entry) => entry.layerId !== undefined)) {
      return String(
        Math.max(
          0,
          layers.findIndex(({ id }) => id === raw),
        ),
      );
    }
    if (values.some((entry) => entry.hidUsage !== undefined)) {
      return keyName(raw);
    }
    if (values.some((entry) => entry.range !== undefined)) return String(raw);
    return undefined;
  };
  for (const part of [value(param1, set?.param1), value(param2, set?.param2)]) {
    if (part !== undefined) parts.push(part);
  }
  // It has a value, but does not say what it means.
  if (!set && param1 !== 0) parts.push(String(param1));
  return parts.join(" ");
}

/** Combos, macros and all else that was put together in Studio. */
export interface Built {
  includes: readonly string[];
  nodes: string;
  sensors: ReadonlyMap<number, string>;
  guessed: readonly string[];
}

/** What somebody wrote around the keymap, and keys that need it. */
export interface Around {
  /** Everything in the file but the keymap itself. */
  head: string;
  /** Bindings the firmware does not know yet, by layer id and key. */
  later: ReadonlyMap<number, ReadonlyMap<number, string>>;
  /** Lines inside a layer, like sensor-bindings, by layer id. */
  inside: ReadonlyMap<number, string>;
  /** Layers without anything, for Studio to fill later. */
  spare?: number;
  /** The file came from the keyboard, so there is nothing that it lacks. */
  isWhole?: boolean;
}

/** The part that comes from the Firmware tab stands between these two. */
export const BUILT_FROM = "/* Built in the Firmware tab of Wafer Studio. */";
export const BUILT_TO = "/* End of what was built there. */";
export const HEAD_MARK = "written by Wafer Studio";

export function writeKeymapFile(
  keymap: Keymap,
  catalog: Catalog,
  rows: number[][],
  deviceName: string,
  built?: Built,
  around?: Around,
): KeymapFile {
  const guessed = new Set<string>(built?.guessed);
  const headers = new Set<string>();
  const nodes = new Set<string>();
  let lost = 0;
  const write = (binding: BehaviorBinding) => {
    if (binding.behaviorId !== 0 && !catalog.behaviors[binding.behaviorId]) {
      lost += 1;
    }
    const text = bindingText(binding, catalog, keymap.layers, (ref) =>
      guessed.add(ref),
    );
    const header = HEADERS[/^&(\w+)/.exec(text)?.[1] ?? ""];
    if (header) headers.add(header);
    return text;
  };

  const table: string[][][] = [];
  const widths: number[] = [];
  const layers = keymap.layers.map((layer, index) => {
    // Two nodes of one name would become one layer.
    const wanted = nodeName(layer.name, index);
    const node = nodes.has(wanted) ? `${wanted}_${index}` : wanted;
    nodes.add(node);
    const own = around?.later.get(layer.id);
    const cells = layer.bindings.map((binding, key) => {
      const text = own?.get(key);
      if (!text) return write(binding);
      // Keys that wait for the next firmware need their names explained as well.
      const header = HEADERS[/^&(\w+)/.exec(text)?.[1] ?? ""];
      if (header) headers.add(header);
      return text;
    });
    const inside = [
      built?.sensors.get(layer.id) ?? around?.inside.get(layer.id),
    ].filter(Boolean);
    const width = Math.max(...cells.map(({ length }) => length)) + 1;
    const lines = rows.map((row) =>
      row
        .map((position) => (cells[position] ?? "&none").padEnd(width))
        .join("")
        .trimEnd(),
    );
    table.push(rows.map((row) => row.map((key) => cells[key] ?? "&none")));
    widths.push(width);
    return [
      `        ${node} {`,
      `            display-name = "${(layer.name || `Layer ${index + 1}`).replace(/["\\]/g, "")}";`,
      "            bindings = <",
      ...lines,
      "            >;",
      ...inside.flatMap((line) => ["", `            ${line}`]),
      "        };",
    ].join("\n");
  });

  const head = around?.head.trim() ?? "";
  const includes = [
    ...new Set([
      "#include <behaviors.dtsi>",
      "#include <dt-bindings/zmk/keys.h>",
      ...[...headers]
        .sort()
        .map((name) => `#include <dt-bindings/zmk/${name}.h>`),
      ...(built?.includes ?? []),
    ]),
  ].filter((line) => !head.includes(line));
  const note = [
    guessed.size > 0
      ? `Check these names against your own config: ${[...guessed].map((ref) => `&${ref}`).join(", ")}`
      : undefined,
    lost > 0
      ? `${lost} ${lost === 1 ? "key does" : "keys do"} something that is not in this firmware. Here it is &none.`
      : undefined,
  ]
    .map((line) => (line ? `\n * ${line}` : ""))
    .join("");
  // ZMK takes these out of a build without Studio.
  for (let index = 0; index < (around?.spare ?? 0); index += 1) {
    layers.push(
      `        studio_${index + 1} {\n            status = "reserved";\n        };`,
    );
  }
  const lacks =
    around?.isWhole || head
      ? ""
      : `
 * Combos, macros and timing in your own file are not part of what Studio can
 * read from the keyboard. Open your .keymap in Studio and they stay.`;
  const start = `/*
 * ${deviceName}, ${HEAD_MARK}.${lacks}${note}
 */`;
  const text = `${[
    start,
    includes.join("\n"),
    head,
    built?.nodes && `${BUILT_FROM}\n${built.nodes}\n${BUILT_TO}`,
  ]
    .filter(Boolean)
    .join("\n\n")}

/ {
    keymap {
        compatible = "zmk,keymap";

${layers.join("\n\n")}
    };
};
`;
  return {
    guessed: [...guessed],
    text,
    spots: spotsIn(text, rows, table, widths),
  };
}

/** The rows of each layer stand under its own "bindings = <", one line each. */
function spotsIn(
  text: string,
  rows: number[][],
  table: string[][][],
  widths: number[],
): Spot[] {
  const lines = text.split("\n");
  const spots: Spot[] = [];
  let at = lines.lastIndexOf('        compatible = "zmk,keymap";');
  table.forEach((cells, layer) => {
    at = lines.indexOf("            bindings = <", at + 1);
    cells.forEach((row, index) =>
      row.forEach((cell, column) => {
        const from = column * widths[layer];
        spots.push({
          layer,
          key: rows[index][column],
          line: at + 1 + index,
          from,
          to: from + cell.length,
        });
      }),
    );
  });
  return spots;
}

export interface ReadLayer {
  name: string;
  /** The same as they are written: `&mt LSHFT F`. */
  texts: string[];
  /** Everything else that stands in the layer and is not its name. */
  inside?: string;
  bindings: (BehaviorBinding | undefined)[];
}

export interface ReadKeymap {
  layers: ReadLayer[];
  /** What the file says and this keyboard cannot take over, as written. */
  skipped: string[];
}

/** What nobody has ever set, at the end: keys of a larger layout. */
function keysOf(keymap: Keymap): number {
  const bindings = keymap.layers[0]?.bindings ?? [];
  let count = bindings.length;
  while (count > 0 && bindings[count - 1].behaviorId === 0) count -= 1;
  return count;
}

const isKeymap = (node: Node) =>
  /"zmk,keymap"/.test(node.props.get("compatible") ?? "") ||
  (node.name === "keymap" && !node.props.has("compatible"));

/** `layer_td: tap_dance_0 { … }` is &layer_td in the file, but not in ZMK. */
function ownRefs(root: Node, catalog: Catalog): Map<string, number> {
  const out = new Map<string, number>();
  const byName = new Map(
    Object.values(catalog.behaviors).map(({ displayName, id }) => [
      displayName,
      id,
    ]),
  );
  for (const node of everyNode(root)) {
    const id = byName.get(textOf(node, "display-name") ?? node.name);
    if (id === undefined || !node.props.has("compatible")) continue;
    for (const label of node.labels) out.set(label, id);
  }
  return out;
}

/**
 * Reads single bindings, already split at the spaces: `["mt", "LSHFT", "F"]`.
 * A file can bring its own names and constants.
 */
function bindingReader(
  keymap: Pick<Keymap, "layers">,
  catalog: Catalog,
  own?: {
    refs: ReadonlyMap<string, number>;
    macros: Macros;
    onStrange: (call: string) => void;
  },
): (entry: string[]) => BehaviorBinding | undefined {
  const refs = new Map<string, number>();
  for (const { displayName, id } of Object.values(catalog.behaviors)) {
    if (isForKnobs(displayName)) continue;
    refs.set(REFS[normalizeName(displayName)] ?? guessRef(displayName), id);
    const label = catalog.refs?.get(displayName);
    if (label) refs.set(label, id);
  }
  own?.refs.forEach((id, ref) => refs.set(ref, id));
  const stockRef = new Map(
    Object.values(catalog.behaviors).map(({ displayName, id }) => [
      id,
      REFS[normalizeName(displayName)],
    ]),
  );
  const constant = (name: string) => {
    const body = own?.macros.get(name)?.body;
    return body === undefined ? undefined : calculate(body, () => undefined);
  };
  const stepOf = {
    mmv: constant("ZMK_POINTING_DEFAULT_MOVE_VAL"),
    msc: constant("ZMK_POINTING_DEFAULT_SCRL_VAL"),
  };

  return ([name, ...args]) => {
    for (const argument of args) {
      const call = /^([A-Za-z_]\w*)\(/.exec(argument)?.[1];
      if (call && !isKnownCall(call)) own?.onStrange(call);
    }
    const id = refs.get(name);
    const behavior = id === undefined ? undefined : catalog.behaviors[id];
    if (id === undefined || !behavior) return undefined;
    const ref = stockRef.get(id) ?? "";

    const valueOf = (raw: string, slot: "param1" | "param2") => {
      const values = behavior.metadata.flatMap((set) => set[slot]);
      if (values.some(({ hidUsage }) => hidUsage)) return usageFromName(raw);
      const known: Record<string, number> = {
        ...FIXED[ref],
        ...(isMoving(ref) ? moves(ref, stepOf[ref]) : {}),
      };
      for (const entry of values) {
        const text = CONSTANTS[ref]?.[normalizeName(entry.name)];
        if (text && entry.constant !== undefined) known[text] = entry.constant;
      }
      const number = calculate(raw, (word, call) =>
        call ? callMove(word, call) : known[word],
      );
      if (number === undefined) return undefined;
      return values.some(({ layerId }) => layerId !== undefined)
        ? keymap.layers[number]?.id
        : number;
    };
    const param1 = args[0] === undefined ? 0 : valueOf(args[0], "param1");
    const param2 = args[1] === undefined ? 0 : valueOf(args[1], "param2");
    if (param1 === undefined || param2 === undefined) return undefined;
    return { behaviorId: id, param1: param1 >>> 0, param2: param2 >>> 0 };
  };
}

/** One binding as an assistant or a person writes it: `&mt LSHFT F`. */
export function readBindingText(
  text: string,
  keymap: Pick<Keymap, "layers">,
  catalog: Catalog,
): BehaviorBinding | undefined {
  const entries = bindingsOf(text.trim());
  if (entries.length !== 1) return undefined;
  return bindingReader(keymap, catalog)(entries[0]);
}

/**
 * Reads the layers of a file for this keyboard.
 *
 * Throws, with a sentence for people, when a layer does not have as many keys
 * as the keyboard. A binding too few in the first row would move all others.
 */
export function readKeymapFile(
  source: string,
  keymap: Keymap,
  catalog: Catalog,
  /** Keys of the layout in use. A keyboard may send more than it shows. */
  keyCount = keysOf(keymap),
): ReadKeymap {
  const file = preprocess(source);
  const root = parseTree(file.text);
  const keymaps = everyNode(root).filter(isKeymap);
  const elsewhere =
    file.elsewhere.length > 0
      ? ` Parts of it are in ${file.elsewhere.join(", ")}, and Studio only has this one.`
      : "";
  if (keymaps.length === 0) {
    throw new Error(`There is no keymap in this file.${elsewhere}`);
  }

  const skipped = new Set<string>(file.open);
  /** Macros that stand between the keys and are defined somewhere else. */
  const strange = new Set<string>();

  const readBinding = bindingReader(keymap, catalog, {
    refs: ownRefs(root, catalog),
    macros: file.macros,
    onStrange: (call) => strange.add(call),
  });

  const layers = keymaps
    .flatMap(({ children }) => children)
    .filter(({ props }) => props.has("bindings"))
    .map((node): ReadLayer => {
      const entries = bindingsOf(node.props.get("bindings") ?? "");
      return {
        name:
          textOf(node, "display-name") ??
          textOf(node, "label") ??
          node.name.replace(/_?layer_?/i, "").replace(/_/g, " "),
        texts: entries.map((entry) => `&${entry.join(" ")}`),
        inside: node.props.has("sensor-bindings")
          ? `sensor-bindings = ${node.props.get("sensor-bindings")?.trim()};`
          : undefined,
        bindings: entries.map((entry) => {
          const binding = readBinding(entry);
          if (!binding) skipped.add(`&${entry.join(" ")}`);
          return binding;
        }),
      };
    });
  if (layers.length === 0) {
    throw new Error(`There are no layers in this file.${elsewhere}`);
  }

  const wrong = layers.find(({ bindings }) => bindings.length !== keyCount);
  if (wrong) {
    const reason =
      strange.size > 0
        ? ` It uses ${[...strange].join(", ")}, which is defined in another file.`
        : elsewhere || " It is for another keyboard or another layout of it.";
    throw new Error(
      `Nothing was changed. The layer “${wrong.name || "without a name"}” has ${wrong.bindings.length} ${wrong.bindings.length === 1 ? "key" : "keys"} in this file, and this keyboard has ${keyCount}.${reason}`,
    );
  }
  return { layers, skipped: [...skipped] };
}

const isKnownCall = (name: string) =>
  (WRAPPERS as readonly string[]).includes(name) || /^MOVE(_[XY])?$/.test(name);

/** MOVE(10, -20), MOVE_X(10) and MOVE_Y(-20). */
function callMove(name: string, args: string[]): number | undefined {
  const [first = NaN, second = 0] = args.map(
    (argument) => calculate(argument, () => undefined) ?? NaN,
  );
  if (Number.isNaN(first) || Number.isNaN(second)) return undefined;
  if (name === "MOVE") return pair(first, second);
  if (name === "MOVE_X") return pair(first, 0);
  return name === "MOVE_Y" ? pair(0, first) : undefined;
}
