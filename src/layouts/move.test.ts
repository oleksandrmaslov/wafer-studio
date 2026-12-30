// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* Every layout of the gallery can be read, and goes onto every demo keyboard. */
import type { Keymap } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { describe, expect, it } from "vitest";
import { createBoardFixture, layoutOf } from "../boards";
import { boardShape } from "../studio/geometry";
import { buildCatalog, readIntent, type Catalog } from "../studio/model/intent";
import { bindingText } from "../studio/model/keymapFile";
import { read } from "../studio/model/reach";
import { readGrid } from "../studio/model/ready";
import { keyOf, viewsOf } from ".";
import { CONTENTS, LAYOUTS, OPENED } from "./kept.fixture";
import { moves, placesOf } from "./move";

const FREE = /^(MIT|Apache-2\.0|BSD-[23]-Clause|ISC|0BSD|CC0-1\.0|Unlicense)$/;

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

describe("the gallery", { timeout: 60_000 }, () => {
  it("keeps only what others may copy, and knows where the rest is", () => {
    expect(LAYOUTS.length).toBeGreaterThan(500);
    expect(new Set(LAYOUTS.map(keyOf)).size).toBe(LAYOUTS.length);
    for (const layout of LAYOUTS) {
      const { at, file, layers, licence, repo, stars } = layout;
      expect(at, repo).toMatch(/^[0-9a-f]{40}$/);
      expect(file, repo).toMatch(/\.keymap$/);
      expect(stars).toBeGreaterThanOrEqual(0);
      expect(layers.length, repo).toBeGreaterThan(1);
      // Without a licence the keys are the author's, and not here.
      expect(CONTENTS[keyOf(layout)] !== undefined, repo).toBe(
        licence !== undefined,
      );
      if (licence) expect(licence, repo).toMatch(FREE);
    }
    expect(Object.keys(CONTENTS)).toHaveLength(OPENED.length);
  });

  it("has the ones that everybody asks for", () => {
    const names = LAYOUTS.map(({ letters, repo }) => `${repo} ${letters}`);
    expect(names).toContain("urob/zmk-config Colemak-DH");
    expect(names).toContain("manna-harbour/miryoku_zmk Colemak-DH");
    expect(names).toContain("manna-harbour/miryoku_zmk QWERTY");
  });

  it("has a key for every binding", () => {
    for (const { keymap, layout, physical } of OPENED) {
      expect(layout.keys, layout.repo).toBe(physical.keys.length);
      expect(layout.layers).toEqual(keymap.layers.map(({ name }) => name));
      for (const { bindings, name } of keymap.layers) {
        expect(bindings, `${layout.repo} ${name}`).toHaveLength(
          physical.keys.length,
        );
        expect(bindings.every(({ behaviorId }) => behaviorId > 0)).toBe(true);
      }
    }
  });

  it("has no layout twice, and none that a keyboard came with", () => {
    const all = OPENED.map(({ catalog, keymap, layout }) => ({
      layout,
      keys: textsOf(keymap, catalog),
    }));
    all.forEach(({ keys, layout }, index) => {
      if (!layout.board) return;
      const { active, catalog, keymap } = keyboard(layout.board);
      if (active === layout.shape) {
        const stock = textsOf(keymap, catalog);
        expect(alike(keys, stock), layout.repo).toBeLessThan(0.92);
      }
      for (const other of all.slice(index + 1)) {
        if (other.layout.board !== layout.board) continue;
        const names = `${layout.repo} and ${other.layout.repo}`;
        expect(alike(keys, other.keys), names).toBeLessThan(0.97);
      }
    });
  });

  it("says something on every key that does something", () => {
    for (const opened of OPENED) {
      const { repo } = opened.layout;
      const { layers } = opened.keymap;
      layers.forEach(({ bindings }, index) => {
        for (const binding of bindings) {
          const intent = readIntent(binding, opened.catalog);
          const to = intent.kind === "hold-tap" ? intent.hold : intent;
          if (to.kind !== "layer") continue;
          expect(to.layerId, repo).toBeLessThan(layers.length);
        }
        for (const { view } of viewsOf(opened, index)) {
          if (view.kind === "through" || view.kind === "none") continue;
          expect(view.main, `${repo}: ${view.title}`).not.toBe("");
          expect(view.title, repo).not.toBe("Not in this firmware");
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

  it("leaves nothing behind on the keyboard it was made for", () => {
    const from = OPENED.find(({ layout }) => layout.board === "glove80")!;
    const { grid, physical } = keyboard("glove80");
    const ways = moves(from, physical, grid!);
    expect(ways.size).toBe(boardShape(layoutOf("glove80", 0)).keys.length);
  });
});
