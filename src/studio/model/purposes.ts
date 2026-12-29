// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Keymap } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { normalizeName } from "../../behaviors/behaviorKinds";
import {
  kb,
  legendForUsage,
  media,
  usageForChar,
  type Computer,
} from "./computer";
import {
  holdOf,
  tapOf,
  withHold,
  writeIntent,
  type Catalog,
  type Intent,
} from "./intent";
import { read, type Reading } from "./reach";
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
 * The left home row has Shift, Ctrl and the rest on every one of them, so that
 * Shift + arrow and Ctrl + F5 work without leaving the layer.
 */
export interface Purpose {
  id: string;
  title: string;
  /** What the layer is called. It has to fit on a key. */
  name: string;
  why: string;
  /** Held while you need it, or switched on and off. */
  opens: "hold" | "toggle";
  question?: string;
  choices: Choice[];
  /** Why this keyboard cannot have it. */
  blocked?: string;
  build: (choice: string) => Changes;
}

type Cell = readonly [row: number, column: number, usage: number | undefined];

const CTRL = 0x01;
const GUI = 0x08;
const withMods = (id: number, mods: number) => kb(id) + mods * 0x1000000;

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

export function layerPurposes(
  context: Omit<ReadyContext, "layerIndex">,
): Purpose[] {
  const { catalog, computer, keymap, layout } = context;
  const wide = withEmptyLayer(keymap);
  const reading = read(wide, catalog, layout.keys.length);
  const sets = new Map(
    readySets({
      ...context,
      keymap: wide,
      reading,
      layerIndex: wide.layers.length - 1,
    }).map((set) => [set.id, set]),
  );
  const grid = readGrid(reading, layout);
  const noGrid = sets.get("arrows")?.blocked;
  const char = (value: string) => usageForChar(value, computer);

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

  /** From the little finger in: Gui, Alt, Ctrl, Shift. */
  const mods = row(1, 0, [kb(0xe3), kb(0xe2), kb(0xe0), kb(0xe1)]);
  const main = computer.system === "mac" ? GUI : CTRL;
  /** Undo, cut, copy, paste, where they always are. */
  const edit = row(
    2,
    0,
    [0x1d, 0x1b, 0x06, 0x19].map((id) => withMods(id, main)),
  );
  const merge = (...parts: Changes[]): Changes =>
    new Map(parts.flatMap((part) => [...part]));
  const set = (id: string, choice = "") =>
    sets.get(id)?.build(choice) ?? new Map();

  const base = reading.intents[0] ?? [];
  const purposes: Purpose[] = [
    {
      id: "numbers",
      title: "Numbers",
      name: "Numbers",
      why: "A number pad under your right hand. Good for sums, dates and tables.",
      opens: "hold",
      question: "What should it send?",
      choices: sets.get("numbers")?.choices ?? [],
      blocked: noGrid,
      build: (choice) =>
        merge(
          set("numbers", choice || "row"),
          put([
            ...mods,
            ...row(0, 0, ["/", "*", "%", "="].map(char)),
            ...row(2, 0, [char("("), char(")"), char(","), char(".")]),
          ]),
        ),
    },
    {
      id: "symbols",
      title: "Symbols",
      name: "Symbols",
      why: "Brackets in pairs and every sign that code needs, right for your computer’s language.",
      opens: "hold",
      choices: [],
      blocked: noGrid ?? sets.get("brackets")?.blocked,
      build: () =>
        merge(
          set("brackets"),
          put([
            ...row(0, 0, ["!", "@", "#", "$", "%"].map(char)),
            ...row(1, 0, ["-", "+", "=", "*", "&"].map(char)),
            ...row(2, 0, ["_", "`", "^", '"', "'"].map(char)),
          ]),
        ),
    },
    {
      id: "arrows",
      title: "Arrows",
      name: "Arrows",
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
      id: "functions",
      title: "F keys",
      name: "F keys",
      why: "F1 to F12 where the number pad would be, with Shift and Ctrl beside them.",
      opens: "hold",
      choices: [],
      blocked: noGrid,
      build: () =>
        put([
          ...mods,
          ...row(0, 5, [kb(0x45), kb(0x40), kb(0x41), kb(0x42)]),
          ...row(1, 5, [kb(0x44), kb(0x3d), kb(0x3e), kb(0x3f)]),
          ...row(2, 5, [kb(0x43), kb(0x3a), kb(0x3b), kb(0x3c)]),
        ]),
    },
    {
      id: "media",
      title: "Music and screen",
      name: "Media",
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
      title: "Computers",
      name: "Computers",
      why: "Jump between your laptop, tablet and phone over Bluetooth.",
      opens: "hold",
      choices: [],
      blocked: sets.get("computers")?.blocked,
      build: () => set("computers"),
    },
    {
      id: "gaming",
      title: "Gaming",
      name: "Gaming",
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
      why: "Every key is see-through. Fill it yourself, or by typing.",
      opens: "hold",
      choices: [],
      build: () => new Map(),
    },
  ];
  return purposes;
}

// ---- The key that opens it ------------------------------------------------------------

export interface Opener {
  position: number;
  name: string;
  /** What the key becomes. */
  make: (layerId: number) => Intent;
}

/** Backspace, Tab, Enter, Escape, Space: keys that are tapped and never held. */
const GOOD = [0x2c, 0x28, 0x2b, 0x2a, 0x29];

/** Keys that can open one more layer and lose nothing by it, best first. */
export function openersFor(
  reading: Reading,
  catalog: Catalog,
  computer: Computer,
  opens: Purpose["opens"],
): Opener[] {
  const canHold = catalog.layerTaps.length > 0;
  return (reading.intents[0] ?? [])
    .flatMap((intent, position): (Opener & { rank: number })[] => {
      if (intent.kind === "none" || intent.kind === "through") {
        const mode = opens === "toggle" ? "toggle" : "hold";
        return catalog.layer[mode] === undefined
          ? []
          : [
              {
                position,
                name: `Free key ${position + 1}`,
                rank: 1,
                make: (layerId) => ({ kind: "layer", layerId, mode }),
              },
            ];
      }
      const tap = tapOf(intent);
      if (opens === "toggle" || !canHold || tap === undefined) return [];
      const rank = GOOD.indexOf(tap & 0xffff);
      if (intent.kind !== "press" || intent.mode !== "normal" || rank < 0) {
        return [];
      }
      return [
        {
          position,
          name: legendForUsage(tap, computer).name,
          rank: rank + 2,
          make: (layerId) => withHold(intent, { kind: "layer", layerId }),
        },
      ];
    })
    .sort((left, right) => left.rank - right.rank)
    .slice(0, 5);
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
  if (within(id, 0x04, 0x1d)) return "letters";
  if (within(id, 0x1e, 0x27)) return usage >>> 24 ? "symbols" : "numbers";
  if (within(id, 0x59, 0x62)) return "numbers";
  if (within(id, 0x4a, 0x52)) return "arrows";
  if (within(id, 0x3a, 0x45) || within(id, 0x68, 0x73)) return "F keys";
  if (within(id, 0x2d, 0x38)) return "symbols";
  return undefined;
}

/** "Numbers, arrows and computers": what somebody would find there. */
export function sayLayer(intents: readonly Intent[], catalog: Catalog): string {
  const counts = new Map<string, number>();
  let used = 0;
  for (const intent of intents) {
    if (intent.kind === "through" || intent.kind === "none") continue;
    used += 1;
    const topic = topicOf(intent, catalog);
    if (topic) counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }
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
