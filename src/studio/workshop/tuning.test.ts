// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * A timing of its own for a hold that is on a key. The key stands on the keyboard,
 * the timing in the browser, and the line for the file comes from both.
 */
import type { Keymap } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { describe, expect, it } from "vitest";
import { createBoardFixture } from "../../boards";
import { buildCatalog, type Hold } from "../model/intent";
import { parseTree } from "../model/keymapSource";
import type { Recipe, Target } from "./model";
import { PLAIN, rulesIn, tune, tunedKeys, type Tuning } from "./tuning";

const { behaviors } = createBoardFixture("corne");
const catalogOf = (list: typeof behaviors) =>
  buildCatalog(Object.fromEntries(list.map((entry) => [entry.id, entry])));
const catalog = catalogOf(behaviors);

const [A, F, J] = [0x70004, 0x70009, 0x7000d];
const [LCTRL, LSHFT, RSHFT] = [0x700e0, 0x700e1, 0x700e5];
const shift: Hold = { kind: "modifier", usage: LSHFT };
const hold = (usage: number, tap: number) => ({
  behaviorId: catalog.modTaps[0],
  param1: usage,
  param2: tap,
});
const letter = { behaviorId: catalog.press!, param1: A, param2: 0 };

/** Ctrl on A, Shift on F and J, and a layer under a thumb. */
const keymap: Keymap = {
  availableLayers: 0,
  maxLayerNameLength: 20,
  layers: [
    {
      id: 7,
      name: "Base",
      bindings: [
        hold(LCTRL, A),
        hold(LSHFT, F),
        hold(RSHFT, J),
        { behaviorId: catalog.layerTaps[0], param1: 9, param2: 0x7002c },
        letter,
      ],
    },
    { id: 9, name: "Nav", bindings: [letter, letter, letter, letter, letter] },
  ],
};

const make = (id: string, on: Target, more: Partial<Tuning> = {}): Tuning => ({
  ...PLAIN,
  id,
  kind: "hold-tap",
  name: id,
  node: id,
  hold: { kind: "key" },
  tap: { kind: "key" },
  hands: { left: [0, 1], right: [2, 3, 4] },
  on,
  ...more,
});
const texts = (recipes: Recipe[], which = keymap, from = catalog) =>
  tunedKeys(recipes, which, from).map(({ key, text }) => `${key} ${text}`);
const keys = (...list: number[]): Target => ({
  kind: "keys",
  keys: list.map((key) => ({ layerId: 7, key })),
});

describe("whose timing it is", () => {
  it("is for one key, every Shift, or every modifier", () => {
    expect(texts([make("one", keys(1))])).toEqual(["1 &one LSHFT F"]);
    expect(texts([make("shifts", { kind: "hold", hold: shift })])).toEqual([
      "1 &shifts LSHFT F",
      "2 &shifts RSHFT J",
    ]);
    expect(texts([make("mods", { kind: "all" })])).toEqual([
      "0 &mods LCTRL A",
      "1 &mods LSHFT F",
      "2 &mods RSHFT J",
    ]);
  });

  it("leaves layers to layers", () => {
    const layers = make(
      "nav",
      { kind: "all" },
      { hold: { kind: "layer" }, flavor: "tap-preferred" },
    );
    expect(texts([layers])).toEqual(["3 &nav 1 SPACE"]);
  });

  it("takes the most exact one", () => {
    expect(
      texts([
        make("mods", { kind: "all" }),
        make("one", keys(1)),
        make("shifts", { kind: "hold", hold: shift }),
      ]),
    ).toEqual(["0 &mods LCTRL A", "1 &one LSHFT F", "2 &shifts RSHFT J"]);
  });

  it("gives each hand its own when only the other hand counts", () => {
    const both = make(
      "hrm",
      { kind: "all" },
      { others: { kind: "other-hand" } },
    );
    expect(texts([both])).toEqual([
      "0 &hrm_left LCTRL A",
      "1 &hrm_left LSHFT F",
      "2 &hrm_right RSHFT J",
    ]);
  });
});

describe("the key on the keyboard counts", () => {
  const changed = (binding: (typeof keymap.layers)[0]["bindings"][0]) => ({
    ...keymap,
    layers: keymap.layers.map((layer, index) =>
      index === 0
        ? {
            ...layer,
            bindings: layer.bindings.map((old, key) =>
              key === 1 ? binding : old,
            ),
          }
        : layer,
    ),
  });

  it("follows another letter, and goes when the hold goes", () => {
    const one = [make("one", keys(1))];
    expect(texts(one, changed(hold(LSHFT, J)))).toEqual(["1 &one LSHFT J"]);
    expect(texts(one, changed(letter))).toEqual([]);
  });

  it("follows a layer that moves", () => {
    const nav = make("nav", { kind: "all" }, { hold: { kind: "layer" } });
    const [base, other] = keymap.layers;
    const swapped = { ...keymap, layers: [other, base] };
    expect(texts([nav], swapped)).toEqual(["3 &nav 0 SPACE"]);
  });

  it("waits for nothing once the firmware has it", () => {
    const there = catalogOf([
      ...behaviors,
      {
        ...behaviors.find(({ id }) => id === catalog.modTaps[0])!,
        id: 99,
        displayName: "one",
      },
    ]);
    expect(texts([make("one", keys(1))], keymap, there)).toEqual([]);
  });
});

describe("a change", () => {
  const at = [{ layerId: 7, key: 1 }];
  const ids = (list: Recipe[]) => list.map(({ id }) => id);

  it("for one key leaves the others as they are", () => {
    const all = make("mods", { kind: "all" });
    const after = tune([all], make("one", keys(1)), at, shift);
    expect(ids(after)).toEqual(["mods", "one"]);
  });

  it("for every Shift also counts for the key it was made on", () => {
    const pair = make("pair", keys(0, 1));
    const shifts = make("shifts", { kind: "hold", hold: shift });
    const after = tune([pair], shifts, at, shift);
    expect(texts(after)).toEqual([
      "0 &pair LCTRL A",
      "1 &shifts LSHFT F",
      "2 &shifts RSHFT J",
    ]);
    expect(ids(tune([make("one", keys(1))], shifts, at, shift))).toEqual([
      "shifts",
    ]);
  });
});

describe("what a hold does now", () => {
  const hands = { left: [0, 1], right: [2, 3] };
  const read = (text: string, ref = "mt") =>
    rulesIn([parseTree(text)], ref, hands);

  it("comes from the devicetree of the firmware", () => {
    expect(
      read(`/ { behaviors { mt: mod_tap {
        compatible = "zmk,behavior-hold-tap";
        flavor = "balanced";
        tapping-term-ms = < 0xb4 >;
        quick-tap-ms = < 0xffffffff >;
        require-prior-idle-ms = < 0x96 >;
        hold-trigger-key-positions = < 0x2 0x3 >;
        hold-trigger-on-release;
      }; }; };`),
    ).toMatchObject({
      flavor: "balanced",
      termMs: 180,
      quickTapMs: undefined,
      idleMs: 150,
      others: { kind: "other-hand" },
      onRelease: true,
      retroTap: false,
    });
  });

  it("or from what somebody changed in the .keymap", () => {
    expect(read("&mt { tapping-term-ms = <240>; retro-tap; };")).toMatchObject({
      flavor: "hold-preferred",
      termMs: 240,
      retroTap: true,
    });
    expect(read("&lt { quick-tap-ms = <120>; };")).toBeUndefined();
  });
});
