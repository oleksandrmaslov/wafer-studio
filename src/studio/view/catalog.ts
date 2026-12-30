// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { withHidImplicitModifiers } from "../../behaviors/actionCatalog";
import { validateBindingParameters } from "../../behaviors/parameters";
import {
  charsForUsage,
  isModifierUsage,
  kb,
  legendForUsage,
  media,
  usageForChar,
  type Computer,
} from "../model/computer";
import { isClosed } from "../model/firmware";
import type { Catalog, Intent } from "../model/intent";
import {
  profileCount,
  profileName,
  viewIntent,
  type ViewContext,
} from "../model/view";

/**
 * Everything a key can become, in groups, for a grid of six columns. The
 * groups follow what a person is looking for, not the tables of the USB
 * standard, and the legends are what this computer really prints.
 */
export type GroupId =
  | "letters"
  | "signs"
  | "editing"
  | "arrows"
  | "function"
  | "pad"
  | "media";

export interface Entry {
  id: string;
  intent: Intent;
  /** On the tile. */
  text: string;
  /** In a sentence, for the tooltip, the screen reader and the filter. */
  name: string;
  char: boolean;
  /** How many of the six columns it takes. */
  span: 1 | 2 | 3;
  /** It ends a connection or interrupts typing. */
  risky?: boolean;
}

export interface Part {
  title?: string;
  entries: Entry[];
  /** Small tiles in rows of their own, as they lie on a keyboard. */
  lines?: { entries: Entry[][]; count: number; isCentred?: boolean };
}

/** The words above the grid. */
export type Chapter = GroupId;

export const CHAPTERS: { id: Chapter; label: string }[] = [
  { id: "letters", label: "Letters" },
  { id: "signs", label: "Signs" },
  { id: "editing", label: "Editing" },
  { id: "arrows", label: "Arrows" },
  { id: "function", label: "F-keys" },
  { id: "pad", label: "Pad" },
  { id: "media", label: "Media" },
];

export interface Group {
  id: GroupId;
  title: string;
  parts: Part[];
}

const press = (usage: number): Intent => ({
  kind: "press",
  usage,
  mode: "normal",
});

function key(usage: number, computer: Computer): Entry {
  const legend = legendForUsage(usage, computer);
  return {
    id: `key:${usage}`,
    intent: press(usage),
    text: legend.text,
    name: legend.name,
    char: legend.char,
    span: 1,
  };
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

const isLetter = (char: string) =>
  char === "ß" || char.toLocaleLowerCase() !== char.toLocaleUpperCase();

/** Rows of ten that belong together. What a language adds comes after them. */
const SIGNS = [".,;:!?'\"-_", "()[]{}<>/\\", "+=*%&#@$|~^`€£§"].map((row) =>
  Array.from(row),
);

/** The three rows of letters as they lie on every keyboard. */
const ROWS = [
  [0x14, 0x1a, 0x08, 0x15, 0x17, 0x1c, 0x18, 0x0c, 0x12, 0x13, 0x2f, 0x30],
  [0x04, 0x16, 0x07, 0x09, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x33, 0x34, 0x31],
  [0x64, 0x1d, 0x1b, 0x06, 0x19, 0x05, 0x11, 0x10, 0x36, 0x37, 0x38],
];
/** Letters that some languages have beside the digits: ß, é, ё. */
const BESIDE = [0x35, ...range(0x1e, 0x27), 0x2d, 0x2e];

/** The rows of this computer's keyboard: where a finger already looks. */
function letterRows(computer: Computer): Entry[][] {
  const lettersOf = (ids: number[]) =>
    ids
      .filter((id) => {
        const [plain] = charsForUsage(kb(id), computer);
        return plain && isLetter(plain.char);
      })
      .map((id) => key(kb(id), computer));
  const digits = Array.from("1234567890").flatMap((digit) => {
    const usage = usageForChar(digit, computer);
    return usage === undefined ? [] : [key(usage, computer)];
  });
  const [top, home, bottom] = ROWS.map(lettersOf);
  return [digits, top, home, [...bottom, ...lettersOf(BESIDE)]];
}

function signLines(computer: Computer): Entry[][] {
  const signs = new Map<string, Entry>();
  for (const id of [...range(0x04, 0x38), 0x64]) {
    for (const { char } of charsForUsage(kb(id), computer)) {
      if (/\d/.test(char) || isLetter(char) || signs.has(char)) continue;
      const usage = usageForChar(char, computer);
      if (usage !== undefined) signs.set(char, key(usage, computer));
    }
  }
  const [stops, brackets, common] = SIGNS.map((row) =>
    row.flatMap((char) => {
      const entry = signs.get(char);
      signs.delete(char);
      return entry ? [entry] : [];
    }),
  );
  const rest = [...common, ...signs.values()];
  return [
    stops,
    brackets,
    ...Array.from({ length: Math.ceil(rest.length / 10) }, (_, index) =>
      rest.slice(index * 10, index * 10 + 10),
    ),
  ];
}

const EDITING = [
  0x28, 0x29, 0x2a, 0x2b, 0x2c, 0x4c, 0x49, 0x39, 0x65, 0x46, 0x47, 0x48,
];
const LEFT = [0xe1, 0xe0, 0xe2, 0xe3];
const RIGHT = [0xe5, 0xe4, 0xe6, 0xe7];
const ARROWS = [0x50, 0x51, 0x52, 0x4f, 0x4a, 0x4d, 0x4b, 0x4e];
/** As it lies on a real number pad, with the operators beside it. */
const PAD = [
  0x5f, 0x60, 0x61, 0x54, 0x55, 0x56, 0x5c, 0x5d, 0x5e, 0x57, 0x58, 0x67, 0x59,
  0x5a, 0x5b, 0x62, 0x63, 0x53,
];
/** Under "In the browser" and "Open" nobody needs to read it again. */
const MEDIA_WORDS: Readonly<Record<number, string>> = {
  0x224: "Back",
  0x225: "Forward",
  0x227: "Reload",
  0x223: "Home page",
  0x221: "Search",
  0x18a: "Mail",
  0x194: "Files",
  0x196: "Browser",
  0x183: "Music",
};
const MEDIA: { title?: string; ids: number[] }[] = [
  { ids: [0xb6, 0xcd, 0xb5, 0xea, 0xe9, 0xe2, 0x70, 0x6f, 0xb7] },
  { title: "In the browser", ids: [0x224, 0x225, 0x227, 0x223, 0x221] },
  { title: "Open", ids: [0x192, 0x18a, 0x194, 0x196, 0x183] },
  { title: "Power", ids: [0x32, 0x30] },
];

/** Firmware says "Turn OFF" and "Hue Up". Studio says "Turn off", "Hue up". */
export function sentenceCase(text: string): string {
  return text
    .split(" ")
    .map((word, index) =>
      index === 0 || (/^[A-Z0-9]{2,3}$/.test(word) && word !== "OFF")
        ? word
        : word.toLocaleLowerCase(),
    )
    .join(" ");
}

/** What a behavior offers, one tile per setting. */
export function choicesFor(
  behaviorId: number,
  catalog: Catalog,
  context: ViewContext,
): Entry[] {
  const behavior = catalog.behaviors[behaviorId];
  if (!behavior) return [];
  const entry = (param1: number, text: string, risky: boolean): Entry => {
    const intent: Intent = { kind: "action", behaviorId, param1, param2: 0 };
    return {
      id: `action:${behaviorId}:${param1}`,
      intent,
      text: sentenceCase(text),
      name: sentenceCase(viewIntent(intent, context).title),
      char: false,
      span: 2,
      risky,
    };
  };
  const constants = behavior.metadata.flatMap(({ param1, param2 }) =>
    param1
      .filter(({ constant }) => constant !== undefined)
      .map(({ constant, name }) => ({
        name,
        constant: constant as number,
        second: param2.some(({ range: values }) => values),
      })),
  );
  if (constants.length === 0) {
    // Reset, tap dances and everything else without a value reports nothing.
    const usable =
      behavior.metadata.length === 0 ||
      validateBindingParameters(behavior.metadata, [], 0, 0);
    if (!usable || isClosed(behavior)) return [];
    return [
      {
        ...entry(
          0,
          behavior.displayName,
          /reset|bootloader|off/i.test(behavior.displayName),
        ),
        span: 3,
      },
    ];
  }
  return constants
    .filter(({ second }) => !second)
    .map(({ constant, name }) =>
      entry(
        constant,
        viewIntent(
          { kind: "action", behaviorId, param1: constant, param2: 0 },
          context,
        ).main || name,
        /clear|disconnect/i.test(name),
      ),
    );
}

const COMPUTER_WORDS: Readonly<Record<string, string>> = {
  "Clear all": "Forget all",
  Clear: "Forget this one",
  "Toggle outputs": "Change over",
  "USB output": "Cable",
  "BLE output": "Bluetooth",
};

export function computerParts(context: ViewContext): Part[] {
  const { catalog, profiles } = context;
  const { bluetooth } = catalog;
  const set = catalog.behaviors[bluetooth ?? -1]?.metadata.find(({ param1 }) =>
    param1.some(({ name }) => /^select/i.test(name)),
  );
  const select = set?.param1.find(({ name }) =>
    /^select/i.test(name),
  )?.constant;
  const count = Math.min(profileCount(catalog), 8);
  const parts: Part[] = [];
  if (bluetooth !== undefined && select !== undefined && count > 0) {
    parts.push({
      title: "Type on",
      entries: range(0, count - 1).map((index) => ({
        id: `computer:${index}`,
        intent: {
          kind: "action",
          behaviorId: bluetooth,
          param1: select,
          param2: index,
        },
        text: profileName(index, profiles),
        name: `Type on ${profileName(index, profiles)}`,
        char: false,
        span: 2,
      })),
    });
  }
  const off = set?.param1.find(({ name }) =>
    /^disconnect/i.test(name),
  )?.constant;
  const said = (entry: Entry): Entry => ({
    ...entry,
    text: COMPUTER_WORDS[entry.text] ?? entry.text,
  });
  if (bluetooth !== undefined) {
    parts.push({
      title: "Bluetooth",
      entries: choicesFor(bluetooth, catalog, context).map(said),
    });
  }
  if (bluetooth !== undefined && off !== undefined && count > 0) {
    parts.push({
      title: "Disconnect",
      entries: range(0, count - 1).map((index) => ({
        id: `off:${index}`,
        intent: {
          kind: "action",
          behaviorId: bluetooth,
          param1: off,
          param2: index,
        },
        text: profileName(index, profiles),
        name: `Disconnect ${profileName(index, profiles)}`,
        char: false,
        span: 2,
      })),
    });
  }
  if (catalog.output !== undefined) {
    parts.push({
      title: "Type through",
      entries: choicesFor(catalog.output, catalog, context)
        // "Nowhere" is only useful to people who write their own firmware.
        .filter(({ text }) => !/^no output$/i.test(text))
        .map(said),
    });
  }
  return parts;
}

/** Everything that can be typed. */
export function keyGroups(computer: Computer): Group[] {
  const keys = (ids: number[]) => ids.map((id) => key(kb(id), computer));
  const rows = letterRows(computer);
  const signs = signLines(computer);
  const groups: Group[] = [
    {
      id: "letters",
      title: "Letters and numbers",
      parts: [
        {
          entries: rows.flat(),
          lines: {
            entries: rows,
            count: Math.max(...rows.map(({ length }) => length)),
            isCentred: true,
          },
        },
      ],
    },
    {
      id: "signs",
      title: "Signs",
      parts: [{ entries: signs.flat(), lines: { entries: signs, count: 10 } }],
    },
    {
      id: "editing",
      title: "Editing",
      parts: [
        { entries: keys(EDITING) },
        { title: "Left hand", entries: keys(LEFT) },
        { title: "Right hand", entries: keys(RIGHT) },
      ],
    },
    {
      id: "arrows",
      title: "Arrows",
      parts: [{ entries: keys(ARROWS) }],
    },
    {
      id: "function",
      title: "Function keys",
      parts: [{ entries: keys([...range(0x3a, 0x45), ...range(0x68, 0x73)]) }],
    },
    {
      id: "pad",
      title: "Number pad",
      parts: [{ entries: keys(PAD) }],
    },
    {
      id: "media",
      title: "Media",
      parts: MEDIA.map(({ title, ids }) => ({
        title,
        entries: ids.map((id): Entry => {
          const entry = key(media(id), computer);
          return {
            ...entry,
            text: MEDIA_WORDS[id] ?? sentenceCase(entry.name),
            span: 2,
          };
        }),
      })),
    },
  ];
  return clean(groups);
}

const clean = (groups: Group[]) =>
  groups
    .map((group) => ({
      ...group,
      parts: group.parts.filter(({ entries }) => entries.length > 0),
    }))
    .filter(({ parts }) => parts.length > 0);

/** One character finds that character, everything longer is part of a name. */
export function filterGroups(groups: Group[], query: string): Group[] {
  const text = query.trim().toLocaleLowerCase();
  if (!text) return groups;
  const single = [...text].length === 1;
  const hit = (entry: Entry) =>
    single
      ? entry.text.toLocaleLowerCase() === text
      : `${entry.name} ${entry.text}`.toLocaleLowerCase().includes(text);
  return clean(
    groups.map((group) => {
      if (!single && group.title.toLocaleLowerCase().includes(text)) {
        return group;
      }
      return {
        ...group,
        parts: group.parts.map((part) =>
          !single && part.title?.toLocaleLowerCase().includes(text)
            ? part
            : { title: part.title, entries: part.entries.filter(hit) },
        ),
      };
    }),
  );
}

export const CHORDS = [
  { id: "shift", mask: 0x02, usage: 0xe1 },
  { id: "ctrl", mask: 0x01, usage: 0xe0 },
  { id: "alt", mask: 0x04, usage: 0xe2 },
  { id: "gui", mask: 0x08, usage: 0xe3 },
] as const;

/** The same tile, sent together with Ctrl, Alt and so on. */
export function withChord(
  entry: Entry,
  mask: number,
  computer: Computer,
): Entry {
  if (mask === 0 || entry.intent.kind !== "press") return entry;
  if (isModifierUsage(entry.intent.usage)) return entry;
  const usage = withHidImplicitModifiers(entry.intent.usage, mask);
  const legend = legendForUsage(usage, computer);
  return {
    ...entry,
    intent: press(usage),
    // The held key is already lit above the grid. The tile only says the rest.
    text: legend.char ? legend.text : entry.text,
    name: legend.name,
  };
}

export function sameIntent(left: Intent, right: Intent): boolean {
  if (left.kind === "press" && right.kind === "press") {
    return left.usage === right.usage;
  }
  if (left.kind === "layer" && right.kind === "layer") {
    return left.layerId === right.layerId && left.mode === right.mode;
  }
  return (
    left.kind === "action" &&
    right.kind === "action" &&
    left.behaviorId === right.behaviorId &&
    left.param1 === right.param1 &&
    left.param2 === right.param2
  );
}
