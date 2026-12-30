// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* Somebody's layout on a keyboard with other keys, and nothing gets lost in silence. */
import { describe, expect, it } from "vitest";
import { BOARDS, createBoardFixture } from "../boards";
import type { Computer } from "../studio/model/computer";
import {
  buildCatalog,
  holdOf,
  tapOf,
  type Intent,
} from "../studio/model/intent";
import { read } from "../studio/model/reach";
import { readGrid } from "../studio/model/ready";
import { openLayout, type Opened } from ".";
import { adapt, MORE, type Adapted, type Target } from "./adapt";
import { OPENED } from "./kept.fixture";

const WINDOWS: Computer = { language: "us", system: "windows" };
const kb = (id: number) => 0x70000 | id;
const [A, F, ESC, TAB, SPACE] = [0x04, 0x09, 0x29, 0x2b, 0x2c].map(kb);

function target(id: string, more: Partial<Target> = {}): Target | undefined {
  const { activePhysicalLayoutIndex, behaviors, keymap, physicalLayouts } =
    createBoardFixture(id);
  const catalog = buildCatalog(
    Object.fromEntries(behaviors.map((entry) => [entry.id, entry])),
  );
  const physical = physicalLayouts[activePhysicalLayoutIndex ?? 0];
  const reading = read(keymap, catalog, physical.keys.length);
  const grid = readGrid(reading, physical);
  return (
    grid && {
      physical,
      grid,
      computer: WINDOWS,
      base: reading.intents[0],
      room: keymap.layers.length + keymap.availableLayers,
      can: () => true,
      ...more,
    }
  );
}
const all = (from: Opened, room = 99) =>
  new Set(from.keymap.layers.map((_, of) => of).slice(0, room));
const pressed = ({ layers }: Adapted, usage: number) =>
  layers.flatMap(({ keys }, layer) =>
    [...keys].flatMap(([key, { intent }]) =>
      tapOf(intent) === usage ? [{ layer, key, intent }] : [],
    ),
  );

/** A layout of our own, on a Corne, to have exactly what is asked for. */
function corne(layers: [string, string][]): Opened {
  const one = OPENED.map(({ layout }) => layout).find(
    ({ board, shape }) => board === "corne" && shape === 1,
  );
  return openLayout(one!, { layers });
}
const ROWS = [
  "2b 14 1a 08 15 17 1c 18 0c 12 13 2a",
  "29 04 16 07 09 0a 0b 0d 0e 0f 33 34",
  "e1 1d 1b 06 19 05 11 10 36 37 38 4c",
].join(" ");
const EMPTY = Array(42).fill("-").join(" ");

describe("everything of a layout", () => {
  const boards = BOARDS.map(({ id }) => id).filter((id) => target(id));
  it.each(boards)(
    "is on a %s, or it is named",
    (id) => {
      const to = target(id)!;
      const missing: string[] = [];
      for (const from of OPENED) {
        const wanted = all(from, to.room);
        const result = adapt(from, to, wanted);
        const where = `${from.layout.repo} on ${id}`;

        expect(result.layers.length, where).toBeLessThanOrEqual(to.room);
        for (const { keys } of result.layers) {
          for (const key of keys.keys()) {
            expect(to.physical.keys[key], where).toBeDefined();
          }
        }
        for (const { to: spots } of result.rules) {
          for (const { key, layer } of spots) {
            expect(result.layers[layer], where).toBeDefined();
            expect(to.physical.keys[key], where).toBeDefined();
          }
        }
        // Every key that types something still types it, or stands in the list.
        const there = new Set<number>();
        const add = (intent: Intent) => {
          const tap = tapOf(intent);
          if (tap !== undefined) there.add(tap);
        };
        result.layers.forEach(({ keys }) =>
          keys.forEach(({ intent }) => add(intent)),
        );
        to.base.forEach((intent, key) => {
          if (!result.layers[0].keys.has(key)) add(intent);
        });
        const lost = new Set(result.lost.map(({ intent }) => tapOf(intent)));
        const isChanged = result.rules.some((rule) => rule.id === "system");
        if (isChanged) continue;
        for (const of of wanted) {
          for (const { behaviorId, param1, param2 } of from.keymap.layers[of]
            .bindings) {
            const { catalog } = from;
            const usage =
              behaviorId === catalog.press
                ? param1
                : catalog.modTaps.includes(behaviorId) ||
                    catalog.layerTaps.includes(behaviorId)
                  ? param2
                  : undefined;
            if (usage === undefined || (usage & 0xffff) >= 0xe0) continue;
            if (!there.has(usage) && !lost.has(usage)) {
              missing.push(`${usage.toString(16)} of ${where}`);
            }
          }
        }
      }
      expect(missing).toEqual([]);
      // A thousand layouts, also on a slow machine.
    },
    60_000,
  );
});

describe("on a smaller keyboard", () => {
  const to = target("cradio")!;
  const from = corne([
    ["base", `${ROWS} e3 mo:1 2c 28 mo:2 e6`],
    ["nav", EMPTY],
    ["sym", EMPTY],
  ]);

  it("holds Shift on the home row and brings Tab and Esc with it", () => {
    const result = adapt(from, to, all(from));
    expect(result.lost).toEqual([]);
    const shift = result.rules.find(({ id }) => id === "mod 1");
    expect(shift?.where).toBe("Hold F or J");
    const [f] = pressed(result, F);
    expect(holdOf(f.intent)).toEqual({ kind: "modifier", usage: kb(0xe1) });
    expect(pressed(result, TAB)).toHaveLength(1);
    expect(pressed(result, ESC)).toHaveLength(1);
    // Space keeps its thumb, and both layers can be opened.
    const [space] = pressed(result, SPACE);
    expect(space.layer).toBe(0);
    const opened = [...result.layers[0].keys.values()].flatMap(({ intent }) => {
      const hold = holdOf(intent);
      return hold?.kind === "layer" ? [hold.layerId] : [];
    });
    expect(new Set(opened)).toEqual(new Set([1, 2]));
  });

  it("does not do what somebody says no to, and names what is gone", () => {
    const off = new Set(["mod 1"]);
    const result = adapt(from, to, all(from), off);
    expect(result.rules.find(({ id }) => id === "mod 1")?.isOff).toBe(true);
    const [f] = pressed(result, F);
    expect(holdOf(f.intent)).toBeUndefined();
    expect(result.lost.map(({ intent }) => tapOf(intent))).toContain(kb(0xe1));
  });

  it("takes only the layers that are wanted, on the own first layer", () => {
    const result = adapt(from, to, new Set([1]));
    expect(result.layers.map(({ of }) => of)).toEqual([undefined, 1]);
    // One key of the own layer opens it, and nothing else changes there.
    expect(result.layers[0].keys.size).toBe(1);
    const [[, { intent }]] = [...result.layers[0].keys];
    expect(holdOf(intent)).toEqual({ kind: "layer", layerId: 1 });
    expect(pressed(result, A)).toEqual([]);
  });

  it("says what the firmware cannot do", () => {
    const can = (intent: Intent) =>
      !(intent.kind === "press" && intent.usage === ESC);
    const result = adapt(from, target("cradio", { can })!, all(from));
    expect(result.lost).toHaveLength(1);
    expect(result.lost[0]).toMatchObject({ layer: 0, why: "firmware" });
  });

  it("gives what is left a layer of its own, when there is room", () => {
    const full = corne([
      ["base", `${ROWS} e3 mo:1 2c 28 mo:2 e6`],
      [
        "fn",
        [...Array(42).keys()].map((at) => (0x3a + at).toString(16)).join(" "),
      ],
      ["sym", EMPTY],
    ]);
    const made = adapt(full, to, all(full));
    const more = made.layers.find(({ of }) => of === MORE);
    expect(more?.keys.size).toBeGreaterThan(4);
    const tight = adapt(full, { ...to, room: 3 }, all(full));
    expect(tight.layers).toHaveLength(3);
    expect(tight.lost.length).toBeGreaterThan(4);
    expect(tight.lost.every(({ why }) => why === "place")).toBe(true);
  });
});

describe("for another computer", () => {
  it("turns the shortcuts of a Mac into those of Windows", () => {
    const from = corne([
      ["base", `${ROWS} e3 mo:1 2c 28 mo:1 e6`],
      ["edit", EMPTY.replace("- - -", "kp:8070006 kp:8070019 kp:807001b")],
    ]);
    const to = target("corne")!;
    const result = adapt(from, to, all(from));
    expect(result.rules.map(({ id }) => id)).toContain("system");
    expect(pressed(result, 0x01070006)).toHaveLength(1);
    expect(pressed(result, 0x08070006)).toEqual([]);

    const mac = { ...to, computer: { ...WINDOWS, system: "mac" as const } };
    expect(adapt(from, mac, all(from)).rules).toEqual([]);
    const kept = adapt(from, to, all(from), new Set(["system"]));
    expect(pressed(kept, 0x08070006)).toHaveLength(1);
  });
});
