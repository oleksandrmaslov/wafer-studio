// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  getHidBaseUsage,
  getHidImplicitModifierMask,
  HID_ACTION_CATALOG,
  withHidImplicitModifiers,
} from "../../behaviors/actionCatalog";
import { normalizeName } from "../../behaviors/behaviorKinds";
import {
  charsForUsage,
  isModifierUsage,
  kb,
  legendForUsage,
  usageForChar,
  type Computer,
} from "../model/computer";
import type { LayerMode } from "../model/intent";
import { bindingText, keyName } from "../model/keymapFile";
import { layerName, viewIntent, type ViewContext } from "../model/view";
import { ALT, CTRL, GUI, SHIFT, shortcutsFor } from "./shortcuts";
import {
  canBeUsed,
  MOUSE_WORDS,
  nameOf,
  SCROLL_WORDS,
  startOf,
  uses,
  type Doing,
  type MouseButton,
  type ScrollWay,
  type Words,
} from "./model";

/** Something a key, a combo or a step can do, as it can be found by typing. */
export interface Option {
  id: string;
  doing: Doing;
  name: string;
  /** Other words people look for. */
  words: string;
  /** The name most keyboards print, when Studio has a friendlier one. */
  alias?: string;
  /** How it stands in the file. */
  zmk: string;
}

export const GROUPS = [
  "Hold these",
  "Layers",
  "Often used",
  "Mouse",
  "Built here",
  "In your firmware",
] as const;
export type GroupName = (typeof GROUPS)[number];

const LAYER_REFS: Readonly<Record<LayerMode, string>> = {
  hold: "mo",
  toggle: "tog",
  next: "sl",
  switch: "to",
};
export const LAYER_MODES: readonly { id: LayerMode; label: string }[] = [
  { id: "hold", label: "While held" },
  { id: "toggle", label: "On, off" },
  { id: "next", label: "Next key" },
  { id: "switch", label: "Go there" },
];

const key = (usage: number): Doing => ({ kind: "key", usage, mode: "normal" });

function keyOption(usage: number, computer: Computer, words = ""): Option {
  const { name, text } = legendForUsage(usage, computer);
  return {
    id: `key:${usage}`,
    doing: key(usage),
    name,
    words: `${text} ${words}`,
    zmk: `&kp ${keyName(usage)}`,
  };
}

const shortcutOptions = (computer: Computer): Option[] =>
  shortcutsFor(computer).map(({ name, usage, words }) => ({
    ...keyOption(usage, computer, `${words} shortcut`),
    id: `shortcut:${name}`,
    name,
  }));

/** What a sign is called, for those who cannot type it to find it. */
const SIGNS: Readonly<Record<string, string>> = {
  ".": "period dot full stop",
  ",": "comma",
  ";": "semicolon",
  ":": "colon",
  "!": "exclamation mark",
  "?": "question mark",
  "'": "apostrophe single quote",
  '"': "double quote quotation mark",
  "-": "minus dash hyphen",
  _: "underscore",
  "(": "left round bracket parenthesis open",
  ")": "right round bracket parenthesis close",
  "[": "left square bracket open",
  "]": "right square bracket close",
  "{": "left curly bracket brace open",
  "}": "right curly bracket brace close",
  "<": "less than angle bracket",
  ">": "greater than angle bracket",
  "/": "slash",
  "\\": "backslash",
  "|": "pipe bar",
  "+": "plus",
  "=": "equals",
  "*": "asterisk star times",
  "%": "percent",
  "&": "ampersand and",
  "#": "hash number sign pound",
  "@": "at sign",
  $: "dollar",
  "€": "euro",
  "£": "pound sterling",
  "~": "tilde",
  "^": "caret circumflex",
  "`": "backtick grave",
  "§": "section paragraph",
};

const signOptions = (computer: Computer): Option[] =>
  Object.entries(SIGNS).flatMap(([char, words]) => {
    const usage = usageForChar(char, computer);
    return usage === undefined ? [] : [keyOption(usage, computer, words)];
  });

const MOUSE_ALIASES: Readonly<Record<MouseButton, string>> = {
  LCLK: "mouse button primary",
  RCLK: "mouse button context menu",
  MCLK: "mouse button wheel",
  MB4: "mouse button browser",
  MB5: "mouse button browser",
};

/** Behaviors that Studio writes from a kind of its own, or that need a key. */
const COVERED =
  /^(key press|key toggle|sticky key|sticky layer|momentary layer|toggle layer|to layer|mod tap|layer tap|mouse key press|mouse move|mouse scroll|transparent|none)$/;

/** Firmware says "Bluetooth: Clear Selected Profile". People do not. */
const sentence = (text: string) =>
  text.replace(/: .*/, (setting) =>
    setting.replace(/(?<= \w+ )[A-Z][a-z]+/g, (word) =>
      word.toLocaleLowerCase(),
    ),
  );

/** Everything else the firmware reports, one entry for each setting. */
function firmware(context: ViewContext, made: ReadonlySet<string>): Option[] {
  const { catalog, layers } = context;
  const list: Option[] = [];
  for (const behavior of Object.values(catalog.behaviors)) {
    const known = normalizeName(behavior.displayName);
    if (COVERED.test(known) || made.has(behavior.displayName)) continue;
    // A person's own hold-taps and layer behaviors need a value from them.
    const needsMore = behavior.metadata.some(({ param1, param2 }) =>
      [...param1, ...param2].some(
        ({ hidUsage, layerId }) => hidUsage || layerId,
      ),
    );
    if (needsMore) continue;
    const add = (param1: number, param2: number) => {
      const binding = { behaviorId: behavior.id, param1, param2 };
      let isGuess = false;
      const text = bindingText(binding, catalog, layers, () => {
        isGuess = true;
      });
      const label = sentence(
        viewIntent({ kind: "action", ...binding }, context).title,
      );
      list.push({
        id: `own:${text}`,
        doing: { kind: "own", text, label, isGuess: isGuess || undefined },
        name: label,
        words: behavior.displayName,
        zmk: text,
      });
    };
    const constants = behavior.metadata.flatMap(({ param1, param2 }) =>
      param1.flatMap(({ constant }) =>
        constant === undefined
          ? []
          : [{ constant, range: param2.find((value) => value.range)?.range }],
      ),
    );
    if (constants.length === 0) add(0, 0);
    for (const { constant, range } of constants) {
      if (!range) add(constant, 0);
      else if (range.max - range.min < 12) {
        for (let at = range.min; at <= range.max; at += 1) add(constant, at);
      }
    }
  }
  return list;
}

export interface Options {
  all: Option[];
  groups: { name: GroupName; options: Option[] }[];
}

/** `self` is the recipe being built. It must not end up inside itself. */
export function allOptions(words: Words, self?: string): Options {
  const { context, recipes } = words;
  const { computer, layers } = context;

  const layerOptions = layers.flatMap(({ id }, index) =>
    // The first layer is always on. You can only go back to it.
    LAYER_MODES.filter(({ id: mode }) => index > 0 || mode === "switch").map(
      ({ id: mode }): Option => {
        const name = layerName(layers, id);
        return {
          id: `layer:${mode}:${id}`,
          doing: { kind: "layer", layerId: id, mode },
          name: {
            hold: `${name} while held`,
            toggle: `${name} on and off`,
            next: `${name} for the next key`,
            switch: `Go to ${name}`,
          }[mode],
          words: "layer open",
          zmk: `&${LAYER_REFS[mode]} ${id}`,
        };
      },
    ),
  );
  const mouse: Option[] = [
    ...(Object.keys(MOUSE_WORDS) as MouseButton[]).map((button) => ({
      id: `mouse:${button}`,
      doing: { kind: "mouse", button } as const,
      name: MOUSE_WORDS[button],
      words: MOUSE_ALIASES[button],
      zmk: `&mkp ${button}`,
    })),
    ...(Object.keys(SCROLL_WORDS) as ScrollWay[]).map((way) => ({
      id: `scroll:${way}`,
      doing: { kind: "scroll", way } as const,
      name: SCROLL_WORDS[way],
      words: "mouse wheel page",
      zmk: `&msc SCRL_${way}`,
    })),
  ];
  const usable = recipes.filter(
    (recipe) =>
      canBeUsed(recipe) &&
      recipe.id !== self &&
      !(self && uses(recipe, recipes).has(self)),
  );
  const made = usable.map(
    (recipe): Option => ({
      id: `made:${recipe.id}`,
      doing: { kind: "made", recipeId: recipe.id },
      name: nameOf(recipe, words),
      words: `${startOf(recipe).zmk} mine built`,
      zmk: `&${recipe.node ?? startOf(recipe).zmk}`,
    }),
  );
  // Once it is built, the firmware reports it too. Once is enough here.
  const own = firmware(
    context,
    new Set(recipes.map((recipe) => nameOf(recipe, words))),
  );
  const nothing: Option = {
    id: "nothing",
    doing: { kind: "nothing" },
    name: "Nothing",
    words: "none empty off",
    zmk: "&none",
  };
  // Letters and signs are where the language of the computer puts them, so the
  // names in that list are only right for an American one.
  const known = HID_ACTION_CATALOG.filter(
    ({ category, modifierMask }) =>
      modifierMask === 0 && category !== "symbols" && category !== "letters",
  ).map(({ usage, name, aliases }) => ({
    ...keyOption(usage, computer, aliases.join(" ")),
    alias: name,
  }));
  const quick = shortcutOptions(computer);
  const holds = [0xe1, 0xe0, 0xe2, 0xe3].map((id) =>
    keyOption(kb(id), computer),
  );

  return {
    all: [
      ...quick,
      ...known,
      ...signOptions(computer),
      ...layerOptions,
      ...mouse,
      ...made,
      ...own,
      nothing,
    ],
    groups: (
      [
        ["Hold these", holds],
        [
          "Layers",
          layerOptions.filter(
            ({ doing }) => doing.kind === "layer" && doing.mode === "hold",
          ),
        ],
        ["Often used", quick.slice(0, 7)],
        ["Mouse", mouse.slice(0, 7)],
        ["Built here", made],
        ["In your firmware", own],
      ] as [GroupName, Option[]][]
    )
      .filter(([, options]) => options.length > 0)
      .map(([name, options]) => ({ name, options })),
  };
}

// ---- Looking for something -----------------------------------------------------------

const plain = (text: string) =>
  text.toLocaleLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");

/** Found as well, but rarely what is meant, or hard to undo. */
const LAST = /\b(all|random|maximum|minimum)\b|^Play$/i;

const HELD: Readonly<Record<string, number>> = {
  shift: SHIFT,
  ctrl: CTRL,
  control: CTRL,
  strg: CTRL,
  alt: ALT,
  option: ALT,
  cmd: GUI,
  command: GUI,
  win: GUI,
  windows: GUI,
  super: GUI,
};

/** "ctrl shift k" is a key with two others held. */
function spoken(query: string, { all }: Options, computer: Computer) {
  const parts = query.split(/[\s+]+/).filter(Boolean);
  let mask = 0;
  while (parts.length > 1 && HELD[parts[0]] !== undefined) {
    mask |= HELD[parts.shift() ?? ""] ?? 0;
  }
  if (mask === 0 || parts.length === 0) return undefined;
  const rest = parts.join(" ");
  const base =
    [...rest].length === 1
      ? usageForChar(rest, computer)
      : all.find(
          ({ doing, name }) =>
            doing.kind === "key" &&
            getHidImplicitModifierMask(doing.usage) === 0 &&
            plain(name).startsWith(rest),
        )?.doing;
  const usage =
    typeof base === "number" ? base : base?.kind === "key" ? base.usage : 0;
  if (!usage) return undefined;
  return keyOption(
    withHidImplicitModifiers(
      getHidBaseUsage(usage),
      getHidImplicitModifierMask(usage) | mask,
    ),
    computer,
  );
}

export function search(
  text: string,
  options: Options,
  computer: Computer,
  most = 24,
): Option[] {
  const query = plain(text.trim());
  if (!query) return [];
  const found: Option[] = [];
  const said = spoken(query, options, computer);
  if (said) found.push(said);
  const single = text.trim();
  if ([...single].length === 1) {
    const usage = usageForChar(single, computer);
    if (usage !== undefined) {
      const own = keyOption(usage, computer);
      // "ö" on a German computer is not in any list of ours.
      found.push(own);
    }
  }
  const parts = query.split(/\s+/);
  const scored = options.all.flatMap((option) => {
    const name = plain(option.name);
    const alias = plain(option.alias ?? "");
    const rest = plain(`${option.words} ${option.zmk}`);
    const both = `${name} ${alias} ${rest}`;
    if (!parts.every((part) => both.includes(part))) return [];
    const starts = (where: string) =>
      where.startsWith(query) || where.includes(` ${query}`);
    const score =
      name === query
        ? 0
        : name.startsWith(query) || alias.startsWith(query)
          ? 1
          : starts(name) || starts(alias)
            ? 2
            : starts(rest)
              ? 3
              : 4;
    // One letter would match half of everything.
    if (query.length === 1 && score > 2) return [];
    // Found by its other name, so that is the name to show.
    const isAlias =
      option.alias !== undefined && !parts.every((part) => name.includes(part));
    return [
      {
        option:
          isAlias && parts.every((part) => alias.includes(part))
            ? { ...option, name: option.alias ?? option.name }
            : option,
        score: score + (LAST.test(option.name) ? 1.5 : 0),
      },
    ];
  });
  scored.sort(
    (left, right) =>
      left.score - right.score ||
      left.option.name.length - right.option.name.length,
  );
  const seen = new Set<string>();
  return [...found, ...scored.map(({ option }) => option)]
    .filter(({ id }) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, most);
}

// ---- What a choice is called in the file ------------------------------------------------

export function zmkText(doing: Doing, words: Words): string {
  switch (doing.kind) {
    case "key":
      return `&${{ normal: "kp", next: "sk", lock: "kt" }[doing.mode]} ${keyName(doing.usage)}`;
    case "layer":
      return `&${LAYER_REFS[doing.mode]} ${doing.layerId}`;
    case "mouse":
      return `&mkp ${doing.button}`;
    case "scroll":
      return `&msc SCRL_${doing.way}`;
    case "own":
      return doing.text;
    case "made": {
      const made = words.recipes.find(({ id }) => id === doing.recipeId);
      return made ? `&${made.node ?? startOf(made).zmk}` : "";
    }
    case "nothing":
      return "&none";
  }
}

/** What stands on the small key in front of a choice. */
export function capText(doing: Doing, computer: Computer): string | undefined {
  if (doing.kind !== "key") return undefined;
  const { text } = legendForUsage(doing.usage, computer);
  return [...text].length <= 5 ? text : undefined;
}

/** Keys that already print something with Shift have no use for a mask. */
export const canTakeMods = (doing: Doing | undefined) =>
  doing?.kind === "key" && !isModifierUsage(doing.usage);

export const printsAlone = (usage: number, computer: Computer) =>
  charsForUsage(usage, computer).length > 0;
