// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorBinding,
  Keymap,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { normalizeName } from "../../behaviors/behaviorKinds";
import { kb, media, usageForChar } from "./computer";
import { isClosed } from "./firmware";
import {
  holdOf,
  tapOf,
  writeIntent,
  type Catalog,
  type Intent,
} from "./intent";
import { read } from "./reach";
import {
  readGrid,
  readySets,
  type Changes,
  type Choice,
  type ReadyContext,
} from "./ready";

/*
 * Whole layers, ready to use. A layer is hard to want: nobody thinks "I need a
 * fourth layer". People think "I need numbers", so that is what they choose, and
 * they get the keys, the name and the key that opens it in one step.
 *
 * Which ones there are and where their keys sit follows what people do who have
 * built this for themselves: 519 published keymaps, counted in LAYOUTS.md.
 */
export type Hand = "left" | "right";

export interface Purpose {
  id: string;
  title: string;
  /** What the layer is called. It has to fit on a key. */
  name: string;
  why: string;
  group: "keys" | "computer" | "typing";
  /** Held while you need it, or switched on and off. */
  opens: "hold" | "toggle";
  question?: string;
  choices: Choice[];
  /** It fits under either hand. The one whose thumb is free is the better one. */
  hands?: boolean;
  /** How many of 100 published keymaps have such a layer. */
  share?: number;
  /** Why this keyboard cannot have it. */
  blocked?: string;
  build: (choice: string, hand?: Hand) => Changes;
  /** Keys that only the .keymap can have, as they stand there. */
  later?: (choice: string) => Map<number, string>;
}

type Cell = readonly [row: number, column: number, usage: number | undefined];

const CTRL = 0x01;
const SHIFT = 0x02;
const ALT = 0x04;
const GUI = 0x08;
const withMods = (usage: number, mods: number) => usage + mods * 0x1000000;

/** The keymap with one more layer on which nothing is yet. */
export function withEmptyLayer(
  keymap: Keymap,
  id = Math.max(...keymap.layers.map((layer) => layer.id)) + 1,
  name = "",
): Keymap {
  const bindings = (keymap.layers[0]?.bindings ?? []).map(() => ({
    behaviorId: 0,
    param1: 0,
    param2: 0,
  }));
  return { ...keymap, layers: [...keymap.layers, { id, name, bindings }] };
}

/** The behaviors with this name, and what one of their values is called. */
function finder({ behaviors }: Catalog) {
  return (name: RegExp, value?: RegExp): BehaviorBinding | undefined => {
    for (const behavior of Object.values(behaviors)) {
      if (!name.test(normalizeName(behavior.displayName))) continue;
      if (isClosed(behavior)) continue;
      if (!value) return { behaviorId: behavior.id, param1: 0, param2: 0 };
      const found = behavior.metadata
        .flatMap(({ param1 }) => param1)
        .find((entry) => value.test(entry.name))?.constant;
      if (found !== undefined) {
        return { behaviorId: behavior.id, param1: found, param2: 0 };
      }
    }
    return undefined;
  };
}

export function layerPurposes(
  context: Omit<ReadyContext, "layerIndex">,
): Purpose[] {
  const { catalog, computer, keymap, layout } = context;
  const wide = withEmptyLayer(keymap);
  const reading = read(wide, catalog, layout.keys.length);
  const setsFor = (layerIndex: number) =>
    new Map(
      readySets({ ...context, keymap: wide, reading, layerIndex }).map(
        (set) => [set.id, set],
      ),
    );
  const sets = setsFor(wide.layers.length - 1);
  const letters = setsFor(0).get("letters");
  const grid = readGrid(reading, layout);
  const noGrid = sets.get("arrows")?.blocked;
  const char = (value: string) => usageForChar(value, computer);
  const find = finder(catalog);
  const isMac = computer.system === "mac";
  const isWindows = computer.system === "windows";

  const put = (cells: readonly Cell[]): Changes => {
    const changes: Changes = new Map();
    for (const [row, column, usage] of cells) {
      const position = grid?.[row]?.[column];
      if (position === undefined || usage === undefined) continue;
      const binding = writeIntent(
        { kind: "press", usage, mode: "normal" },
        catalog,
      );
      if (binding) changes.set(position, binding);
    }
    return changes;
  };
  const row = (line: number, from: number, usages: (number | undefined)[]) =>
    usages.map((usage, index): Cell => [line, from + index, usage]);
  /** What the keyboard itself does. A part that it does not have stays away. */
  const own = (
    cells: readonly (readonly [number, number, BehaviorBinding | undefined])[],
  ): Changes =>
    new Map(
      cells.flatMap(([line, column, binding]) => {
        const position = grid?.[line]?.[column];
        return position === undefined || !binding ? [] : [[position, binding]];
      }),
    );

  /** From the little finger in: Gui, Alt, Ctrl, Shift. */
  const mods = row(1, 0, [kb(0xe3), kb(0xe2), kb(0xe0), kb(0xe1)]);
  const main = isMac ? GUI : CTRL;
  /** A letter with something held, whatever language the computer has. */
  const hold = (key: string | number, held: number) => {
    const usage = typeof key === "number" ? kb(key) : char(key);
    return usage === undefined ? undefined : withMods(usage, held);
  };
  /** Undo, cut, copy, paste, where they are on the keyboard. */
  const edit = row(
    2,
    0,
    ["z", "x", "c", "v"].map((key) => hold(key, main)),
  );
  const merge = (...parts: Changes[]): Changes =>
    new Map(parts.flatMap((part) => [...part]));
  const set = (id: string, choice = "") =>
    sets.get(id)?.build(choice) ?? new Map();

  /** Everything under the other hand: the block as it is, the fingers mirrored. */
  const swap = (changes: Changes): Changes => {
    const cellOf = new Map(
      (grid ?? []).flatMap((line, at) =>
        line.flatMap((position, column) =>
          position === undefined
            ? []
            : [[position, [at, column] as const] as const],
        ),
      ),
    );
    return new Map(
      [...changes].flatMap(([position, binding]) => {
        const cell = cellOf.get(position);
        if (!cell) return [];
        const [line, column] = cell;
        const to =
          column > 4
            ? [4, 1, 2, 3, 0][column - 5]
            : line === 1
              ? 9 - column
              : [6, 7, 8, 9, 5][column];
        const next = grid?.[line]?.[to];
        return next === undefined ? [] : [[next, binding]];
      }),
    );
  };
  const under = (hand: Hand | undefined, changes: Changes) =>
    hand === "left" ? swap(changes) : changes;

  const hasLights = Boolean(find(/underglow|backlight/, /^toggle/i));
  const hasRadio = !sets.get("computers")?.blocked;
  const click = (value: RegExp) => find(/^mouse key press$/, value);
  const base = reading.intents[0] ?? [];
  const purposes: Purpose[] = [
    {
      id: "arrows",
      title: "Arrows",
      name: "Arrows",
      group: "keys",
      share: 90,
      why: "Move through text, select, copy and paste without leaving the home row.",
      opens: "hold",
      question: "How should they sit?",
      choices: sets.get("arrows")?.choices ?? [],
      blocked: noGrid,
      build: (choice) =>
        merge(
          set("arrows", choice || "row"),
          put([
            ...mods,
            ...edit,
            ...(choice === "tee"
              ? row(2, 6, [kb(0x2a), kb(0x4c)])
              : row(0, 5, [kb(0x2a), kb(0x4c)])),
          ]),
        ),
    },
    {
      id: "numbers",
      title: "Numbers",
      name: "Numbers",
      group: "keys",
      share: 88,
      why: "A number pad under one hand. Good for sums, dates and tables.",
      opens: "hold",
      question: "What should it send?",
      choices: sets.get("numbers")?.choices ?? [],
      hands: true,
      blocked: noGrid,
      build: (choice, hand) =>
        under(
          hand,
          merge(
            set("numbers", choice || "row"),
            put([
              ...mods,
              ...row(0, 0, ["/", "*", "%", "="].map(char)),
              ...row(2, 0, [char("("), char(")"), char(","), char(".")]),
            ]),
          ),
        ),
    },
    {
      id: "symbols",
      title: "Symbols",
      name: "Symbols",
      group: "keys",
      share: 74,
      why: "Brackets in pairs and every sign that code needs, right for your computer’s language.",
      opens: "hold",
      question: "Where should they be?",
      choices: [
        { id: "code", label: "Best for code" },
        { id: "known", label: "Where you know them" },
      ],
      blocked: noGrid ?? sets.get("brackets")?.blocked,
      build: (choice) =>
        choice === "known"
          ? put([
              // The number row with Shift, as it is printed on your keys.
              ...row(
                0,
                0,
                Array.from({ length: 10 }, (_, key) => hold(0x1e + key, SHIFT)),
              ),
              ...mods,
              ...row(1, 5, ["-", "=", "[", "]", "\\"].map(char)),
              ...row(2, 5, ["_", "+", "{", "}", "|"].map(char)),
              ...row(2, 0, ["`", "~", '"', "'"].map(char)),
            ])
          : merge(
              set("brackets"),
              put([
                ...row(0, 0, ["!", "@", "#", "$", "%"].map(char)),
                ...row(1, 0, ["-", "+", "=", "*", "&"].map(char)),
                ...row(2, 0, ["_", "`", "^", '"', "'"].map(char)),
              ]),
            ),
    },
    {
      id: "functions",
      title: "F keys",
      name: "F keys",
      group: "keys",
      share: 80,
      why: "F1 to F12 where the number pad would be, with Shift and Ctrl beside them.",
      opens: "hold",
      choices: [],
      hands: true,
      blocked: noGrid,
      build: (_, hand) =>
        under(
          hand,
          put([
            ...mods,
            ...row(0, 6, [kb(0x40), kb(0x41), kb(0x42), kb(0x45)]),
            ...row(1, 6, [kb(0x3d), kb(0x3e), kb(0x3f), kb(0x44)]),
            ...row(2, 6, [kb(0x3a), kb(0x3b), kb(0x3c), kb(0x43)]),
          ]),
        ),
    },
    {
      id: "both",
      title: "Numbers and arrows",
      name: "Numbers",
      group: "keys",
      share: 30,
      why: "One layer for both: the number row where you know it, arrows below. Good to start with.",
      opens: "hold",
      choices: [],
      blocked: noGrid,
      build: () =>
        merge(
          set("arrows", "row"),
          put([
            ...row(
              0,
              0,
              ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map(char),
            ),
            ...mods,
            ...edit,
          ]),
        ),
    },
    {
      id: "windows",
      title: "Windows and tabs",
      name: "Windows",
      group: "computer",
      share: 26,
      why: "Tabs, windows and desktops, each on one key instead of three.",
      opens: "hold",
      choices: [],
      blocked: noGrid,
      build: () =>
        put([
          ...mods,
          ...edit,
          // Tabs, from the outside in: back and forth, new, again, away.
          [1, 6, hold(0x2b, CTRL + SHIFT)],
          [1, 7, hold(0x2b, CTRL)],
          [0, 6, hold("t", main)],
          [0, 7, hold("t", main + SHIFT)],
          [0, 8, hold("w", main)],
          [0, 9, hold("f", main)],
          // Desktops beside them, windows below.
          [
            1,
            5,
            hold(0x50, isMac ? CTRL : isWindows ? CTRL + GUI : CTRL + ALT),
          ],
          [
            1,
            8,
            hold(0x4f, isMac ? CTRL : isWindows ? CTRL + GUI : CTRL + ALT),
          ],
          [
            1,
            9,
            isMac ? hold(0x52, CTRL) : isWindows ? hold(0x2b, GUI) : kb(0xe3),
          ],
          ...(isMac
            ? row(2, 5, [
                hold("h", GUI),
                hold("m", GUI),
                hold("f", CTRL + GUI),
                hold(0x35, GUI),
              ])
            : row(2, 5, [
                hold(0x50, GUI),
                hold(0x51, GUI),
                hold(0x52, GUI),
                hold(0x4f, GUI),
              ])),
          // Under the other hand: search, picture of the screen, lock, close.
          [0, 0, isMac ? hold("q", GUI) : hold(0x3d, ALT)],
          [0, 1, isMac ? hold("q", CTRL + GUI) : hold("l", GUI)],
          [
            0,
            2,
            isMac
              ? hold("4", SHIFT + GUI)
              : isWindows
                ? hold("s", SHIFT + GUI)
                : kb(0x46),
          ],
          [
            0,
            3,
            isMac ? hold(0x2c, GUI) : isWindows ? hold("s", GUI) : undefined,
          ],
        ]),
    },
    {
      id: "mouse",
      title: "Mouse",
      name: "Mouse",
      group: "computer",
      share: 26,
      why: "Move the pointer, click and scroll from the home row.",
      opens: "hold",
      question: "How should it move?",
      choices: [
        { id: "row", label: "In a row" },
        { id: "tee", label: "Like arrow keys" },
      ],
      blocked: noGrid,
      build: () =>
        merge(
          put(row(2, 0, [kb(0xe3), kb(0xe2), kb(0xe0), kb(0xe1)])),
          own([
            [1, 3, click(/^(mb1|left)/i)],
            [1, 2, click(/^(mb2|right)/i)],
            [1, 1, click(/^(mb3|middle)/i)],
            [0, 2, click(/^(mb4|back)/i)],
            [0, 3, click(/^(mb5|forward)/i)],
          ]),
        ),
      later: (choice) => {
        const texts = new Map<number, string>();
        const write = (line: number, column: number, text: string) => {
          const position = grid?.[line]?.[column];
          if (position !== undefined) texts.set(position, text);
        };
        const go = ["LEFT", "DOWN", "UP", "RIGHT"];
        if (choice === "tee") {
          const cells = [
            [1, 6],
            [1, 7],
            [0, 7],
            [1, 8],
          ];
          go.forEach((way, at) =>
            write(cells[at][0], cells[at][1], `&mmv MOVE_${way}`),
          );
          write(0, 6, "&msc SCRL_LEFT");
          write(0, 8, "&msc SCRL_RIGHT");
          write(0, 9, "&msc SCRL_UP");
          write(1, 9, "&msc SCRL_DOWN");
        } else {
          go.forEach((way, at) => {
            write(1, 5 + at, `&mmv MOVE_${way}`);
            write(2, 5 + at, `&msc SCRL_${way}`);
          });
        }
        if (!click(/^(mb1|left)/i)) {
          write(1, 3, "&mkp LCLK");
          write(1, 2, "&mkp RCLK");
          write(1, 1, "&mkp MCLK");
          write(0, 2, "&mkp MB4");
          write(0, 3, "&mkp MB5");
        }
        return texts;
      },
    },
    {
      id: "media",
      title: "Music and screen",
      name: "Media",
      group: "computer",
      share: 60,
      why: "Play, skip, volume, brightness and screenshots.",
      opens: "hold",
      choices: [],
      blocked: noGrid,
      build: () =>
        merge(
          set("media"),
          put([
            [2, 7, media(0x70)],
            [2, 8, media(0x6f)],
            [0, 9, kb(0x46)],
          ]),
        ),
    },
    {
      id: "computers",
      title: hasLights
        ? hasRadio
          ? "Computers and lights"
          : "Lights"
        : "Computers",
      name: "Keyboard",
      group: "computer",
      share: 83,
      why: "What the keyboard itself can do: which computer it types on, its lights, and the keys for a new firmware. You need it rarely, so it stays out of the way.",
      opens: "hold",
      choices: [],
      blocked:
        noGrid ??
        (hasRadio || hasLights ? undefined : sets.get("computers")?.blocked),
      build: () =>
        merge(
          set("computers"),
          own([
            [2, 0, find(/output/, /^toggle/i)],
            [
              0,
              6,
              find(/underglow/, /^toggle/i) ?? find(/backlight/, /^toggle/i),
            ],
            [0, 7, find(/underglow/, /^next effect/i)],
            [1, 6, find(/underglow/, /^hue down/i)],
            [
              1,
              7,
              find(/underglow/, /^brightness down/i) ??
                find(/backlight/, /^decrease/i),
            ],
            [
              1,
              8,
              find(/underglow/, /^brightness up/i) ??
                find(/backlight/, /^increase/i),
            ],
            [1, 9, find(/underglow/, /^hue up/i)],
            // Far from everything, so that nobody hits them by accident.
            [0, 0, find(/^studio unlock$/)],
            [2, 9, find(/^bootloader$/)],
          ]),
        ),
    },
    {
      id: "alphabet",
      title: "Second alphabet",
      name: "Letters",
      group: "typing",
      share: 25,
      why: "Learn Colemak and have a way back, or keep a QWERTY for games and for others who use your keyboard.",
      opens: "toggle",
      question: "Which one?",
      choices: letters?.choices ?? [],
      blocked: letters?.blocked,
      build: (choice) =>
        letters?.build(choice || letters.choices[0]?.id) ?? new Map(),
    },
    {
      id: "gaming",
      title: "Gaming",
      name: "Gaming",
      group: "typing",
      share: 16,
      why: "Your letters without any hold, so no key waits to see what you mean. Switch it on before you play.",
      opens: "toggle",
      choices: [],
      blocked: base.some((intent) => holdOf(intent))
        ? undefined
        : "No key of yours has a hold, so nothing waits. You need no layer for this.",
      build: () => {
        const changes: Changes = new Map();
        base.forEach((intent, position) => {
          const tap = tapOf(intent);
          if (tap === undefined || !holdOf(intent)) return;
          // Keys that open a layer stay, or there would be no way out of here.
          if (holdOf(intent)?.kind === "layer") return;
          const binding = writeIntent(
            { kind: "press", usage: tap, mode: "normal" },
            catalog,
          );
          if (binding) changes.set(position, binding);
        });
        return changes;
      },
    },
    {
      id: "empty",
      title: "Empty",
      name: "",
      group: "typing",
      why: "Every key is see-through. Fill it yourself, or by typing.",
      opens: "hold",
      choices: [],
      build: () => new Map(),
    },
  ];
  return purposes;
}

// ---- What is on a layer -----------------------------------------------------------------

const within = (id: number, from: number, to: number) => id >= from && id <= to;

function topicOf(intent: Intent, catalog: Catalog): string | undefined {
  if (intent.kind === "action") {
    const name = normalizeName(
      catalog.behaviors[intent.behaviorId]?.displayName ?? "",
    );
    if (name === "bluetooth" || name === "output selection") return "computers";
    if (name.startsWith("mouse")) return "mouse";
    if (/underglow|backlight/.test(name)) return "lights";
    return undefined;
  }
  const usage = tapOf(intent);
  if (usage === undefined) return undefined;
  const page = (usage >>> 16) & 0xff;
  const id = usage & 0xffff;
  if (page === 0x0c) return "media";
  // Shift alone still types something. Ctrl and the like are for shortcuts.
  if ((usage >>> 24) & ~(SHIFT * 0x11)) return "shortcuts";
  if (within(id, 0x04, 0x1d)) return "letters";
  if (within(id, 0x1e, 0x27)) return usage >>> 24 ? "symbols" : "numbers";
  if (within(id, 0x59, 0x62)) return "numbers";
  if (within(id, 0x4a, 0x52)) return "arrows";
  if (within(id, 0x3a, 0x45) || within(id, 0x68, 0x73)) return "F keys";
  if (within(id, 0x2d, 0x38)) return "symbols";
  return undefined;
}

function countTopics(intents: readonly Intent[], catalog: Catalog) {
  const counts = new Map<string, number>();
  let used = 0;
  for (const intent of intents) {
    if (intent.kind === "through" || intent.kind === "none") continue;
    used += 1;
    const topic = topicOf(intent, catalog);
    if (topic) counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }
  return { counts, used };
}

/** From how many keys on a layer already does the job. */
const ENOUGH: Readonly<Record<string, readonly [topic: string, keys: number]>> =
  {
    arrows: ["arrows", 4],
    numbers: ["numbers", 9],
    symbols: ["symbols", 9],
    functions: ["F keys", 9],
    computers: ["computers", 2],
    mouse: ["mouse", 3],
    media: ["media", 3],
  };

/** Is this what the layer is already for? */
export function isFor(
  purposeId: string,
  intents: readonly Intent[],
  catalog: Catalog,
): boolean {
  const need = ENOUGH[purposeId];
  return Boolean(
    need && (countTopics(intents, catalog).counts.get(need[0]) ?? 0) >= need[1],
  );
}

/** "Numbers, arrows and computers": what somebody would find there. */
export function sayLayer(intents: readonly Intent[], catalog: Catalog): string {
  const { counts, used } = countTopics(intents, catalog);
  if (used === 0) return "Empty";
  const topics = [...counts]
    .filter(([, count]) => count >= 3)
    .sort(([, left], [, right]) => right - left)
    .slice(0, 3)
    .map(([topic]) => topic);
  if (topics.length === 0) return `${used} ${used === 1 ? "key" : "keys"}`;
  const last = topics.pop() as string;
  const text = topics.length > 0 ? `${topics.join(", ")} and ${last}` : last;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
