// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* Every layout of the gallery can be read, and goes onto every demo keyboard. */
import type { Keymap } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { describe, expect, it } from "vitest";
import { BOARDS, createBoardFixture, layoutOf } from "../boards";
import { boardShape } from "../studio/geometry";
import {
  buildCatalog,
  readIntent,
  tapOf,
  type Catalog,
} from "../studio/model/intent";
import { bindingText, readBindingText } from "../studio/model/keymapFile";
import { read } from "../studio/model/reach";
import { readGrid } from "../studio/model/ready";
import { openLayout, viewsOf, type Collection } from ".";
import data from "./layouts.json";
import { moves, moveTo, placesOf } from "./move";

const { blocks, layouts } = data as unknown as Collection;
const FREE = ["MIT", "Apache-2.0", "BSD-3-Clause", "ISC", "0BSD", "CC0-1.0"];

function keyboard(id: string) {
  const { activePhysicalLayoutIndex, behaviors, keymap, physicalLayouts } =
    createBoardFixture(id);
  const catalog = buildCatalog(
    Object.fromEntries(behaviors.map((entry) => [entry.id, entry])),
  );
  const physical = physicalLayouts[activePhysicalLayoutIndex ?? 0];
  const grid = readGrid(read(keymap, catalog), physical);
  const active = activePhysicalLayoutIndex ?? 0;
  return { active, catalog, grid, keymap, physical };
}

const textsOf = ({ layers }: Keymap, catalog: Catalog) =>
  layers.map(({ bindings }) =>
    bindings.map((binding) => bindingText(binding, catalog, layers)),
  );
/** How many of the keys are the same, from 0 to 1. */
function alike(first: string[][], second: string[][]) {
  const count = (layers: string[][]) =>
    layers.reduce((sum, keys) => sum + keys.length, 0);
  const same = first.reduce(
    (sum, keys, layer) =>
      sum + keys.filter((text, key) => text === second[layer]?.[key]).length,
    0,
  );
  return same / Math.max(count(first), count(second));
}

describe("the gallery", () => {
  it("has names, licences and a key for every binding", () => {
    expect(layouts.length).toBeGreaterThan(150);
    for (const layout of layouts) {
      expect(FREE, layout.repo).toContain(layout.licence);
      expect(layout.at).toMatch(/^[0-9a-f]{40}$/);
      const { keymap, physical } = openLayout(layout, blocks);
      for (const { bindings, name } of keymap.layers) {
        expect(bindings, `${layout.repo} ${name}`).toHaveLength(
          physical.keys.length,
        );
        expect(bindings.every(({ behaviorId }) => behaviorId > 0)).toBe(true);
      }
    }
  });

  it("has no layout twice, and none that a keyboard came with", () => {
    const all = layouts.map((layout) => {
      const { catalog, keymap } = openLayout(layout, blocks);
      return { layout, keys: textsOf(keymap, catalog) };
    });
    all.forEach(({ keys, layout }, index) => {
      const { active, catalog, keymap } = keyboard(layout.board);
      if (active === layout.shape) {
        const stock = textsOf(keymap, catalog);
        expect(alike(keys, stock), layout.repo).toBeLessThan(0.85);
      }
      for (const other of all.slice(index + 1)) {
        if (other.layout.board !== layout.board) continue;
        const names = `${layout.repo} and ${other.layout.repo}`;
        expect(alike(keys, other.keys), names).toBeLessThan(0.9);
      }
    });
  });

  it("says something on every key that does something", () => {
    for (const layout of layouts) {
      const opened = openLayout(layout, blocks);
      opened.keymap.layers.forEach((_, index) => {
        const { layers } = opened.keymap;
        for (const binding of layers[index].bindings) {
          const intent = readIntent(binding, opened.catalog);
          const to = intent.kind === "hold-tap" ? intent.hold : intent;
          if (to.kind !== "layer") continue;
          expect(to.layerId, layout.repo).toBeLessThan(layers.length);
        }
        for (const { view } of viewsOf(opened, index)) {
          if (view.kind === "through" || view.kind === "none") continue;
          expect(view.main, `${layout.repo}: ${view.title}`).not.toBe("");
          expect(view.title, layout.repo).not.toBe("Not in this firmware");
        }
      });
    }
  });
});

describe("on another keyboard", () => {
  const names = (id: string) => {
    const { grid, physical } = keyboard(id);
    return placesOf(physical, grid!);
  };

  it("finds the same places", () => {
    const corne = names("corne");
    expect(corne.size).toBe(42);
    expect(corne.get("left 1")).toBe(12);
    expect(corne.get("right 0")).toBe(11);
    // Space and Enter are the inner thumb keys of a Corne.
    expect(corne.get("left thumb 0")).toBe(38);
    expect(corne.get("right thumb 0")).toBe(39);

    const lily = names("lily58");
    expect(lily.get("number 0")).toBe(1);
    expect(lily.get("0 0")).toBe(13);
    expect(names("cradio").has("left 0")).toBe(false);
  });

  it("puts letters on letters and thumbs under thumbs", () => {
    const layout = layouts.find(
      ({ board, letters, shape }) =>
        board === "corne" && shape === 1 && letters === "Colemak-DH",
    )!;
    const opened = openLayout(layout, blocks);
    for (const { id } of BOARDS) {
      const { catalog, grid, keymap, physical } = keyboard(id);
      // Number pads have no place for letters.
      if (!grid) continue;
      const { keys, left, newLayers, renames } = moveTo(
        opened,
        keymap,
        physical,
        grid,
      );
      const room = keymap.layers.length + keymap.availableLayers;
      expect(left).toBe(Math.max(0, layout.layers.length - room));
      expect(newLayers.length + renames.length).toBeGreaterThan(0);
      const q = keys.find(
        ({ key, layer }) => layer === 0 && key === grid[0][1],
      );
      const read = readBindingText(q!.binding, keymap, catalog);
      expect(read && tapOf(readIntent(read, catalog)), id).toBe(0x7001a);
      const taken = keys.map(({ key, layer }) => `${layer} ${key}`);
      expect(new Set(taken).size, "one thing for each key").toBe(taken.length);
      expect(keys.every(({ key }) => key < physical.keys.length)).toBe(true);
    }
  });

  it("leaves nothing behind on the keyboard it was made for", () => {
    const layout = layouts.find(({ board }) => board === "glove80")!;
    const { grid, physical } = keyboard("glove80");
    const ways = moves(openLayout(layout, blocks), physical, grid!);
    expect(ways.size).toBe(boardShape(layoutOf("glove80", 0)).keys.length);
  });
});
