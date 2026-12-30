// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import type {
  BehaviorBinding,
  Keymap,
  PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { layoutOf, stockBehaviors } from "../boards";
import type { BoardKey } from "../studio/desk";
import type { Computer } from "../studio/model/computer";
import { buildCatalog, type Catalog } from "../studio/model/intent";
import { viewBinding, type ViewContext } from "../studio/model/view";

/*
 * Layouts that people made for themselves and allow others to use. They live in
 * layouts.json, which scripts/build-layouts.py writes from the files on GitHub, and
 * they are fetched when somebody opens the gallery.
 */

export type Trait = "holds" | "sticky" | "combos" | "mouse";

export interface Layout {
  /** Whose it is, as on GitHub. */
  by: string;
  repo: string;
  file: string;
  /** The commit it was read from. */
  at: string;
  licence: string;
  /** Who the licence names. */
  whose: string;
  board: string;
  shape: number;
  /** QWERTY, Colemak … or nothing when it is an order of their own. */
  letters: string;
  has: Trait[];
  combos: number;
  /** Of its repository on GitHub, when the list was made. They are sorted by it. */
  stars: number;
  /** Name, and what is on the keys. */
  layers: [string, string][];
}

export interface Collection {
  layouts: Layout[];
  /** Where the thirty letters are, for each shape. */
  blocks: Record<string, (number | null)[]>;
}

export const loadLayouts = async (): Promise<Collection> =>
  (await import("./layouts.json")).default as unknown as Collection;

export const linkTo = ({ at, file, repo }: Layout) =>
  `https://github.com/${repo}/blob/${at}/${file}`;

/** A layout as if a keyboard had told it. */
export interface Opened {
  layout: Layout;
  physical: PhysicalLayout;
  /** Three rows of ten. */
  grid: (number | undefined)[][];
  keymap: Keymap;
  behaviors: GetBehaviorDetailsResponse[];
  catalog: Catalog;
}

const US: Computer = { language: "us", system: "windows" };

export function openLayout(
  layout: Layout,
  blocks: Collection["blocks"],
): Opened {
  const behaviors: Record<number, GetBehaviorDetailsResponse> = {};
  const ids = new Map<string, number>();
  const add = (
    ref: string,
    behavior: Omit<GetBehaviorDetailsResponse, "id">,
  ) => {
    const id = ids.size + 1;
    ids.set(ref, id);
    behaviors[id] = { id, ...behavior };
    return id;
  };
  stockBehaviors().forEach((behavior, ref) => add(ref, behavior));

  const read = (token: string): BehaviorBinding => {
    if (token === "-" || token === ".") {
      const ref = token === "-" ? "trans" : "none";
      return { behaviorId: ids.get(ref) ?? 0, param1: 0, param2: 0 };
    }
    // Something of their own that no other firmware has. It keeps its name.
    if (token.startsWith("?")) {
      const displayName = token.slice(1).replace(/_/g, " ").trim();
      const id = ids.get(token) ?? add(token, { displayName, metadata: [] });
      return { behaviorId: id, param1: 0, param2: 0 };
    }
    if (/^[0-9a-f]{2}$/.test(token)) {
      return {
        behaviorId: ids.get("kp") ?? 0,
        param1: 0x70000 | Number.parseInt(token, 16),
        param2: 0,
      };
    }
    const [ref, first = "0", second = "0"] = token.split(":");
    return {
      behaviorId: ids.get(ref) ?? 0,
      param1: Number.parseInt(first, 16),
      param2: Number.parseInt(second, 16),
    };
  };

  const block = blocks[`${layout.board}:${layout.shape}`] ?? [];
  const layers = layout.layers.map(([name, keys], id) => ({
    id,
    name,
    bindings: keys.split(" ").map(read),
  }));
  return {
    layout,
    physical: layoutOf(layout.board, layout.shape),
    grid: [0, 1, 2].map((row) =>
      block.slice(row * 10, row * 10 + 10).map((place) => place ?? undefined),
    ),
    keymap: { layers, availableLayers: 0, maxLayerNameLength: 20 },
    behaviors: Object.values(behaviors),
    catalog: buildCatalog(behaviors),
  };
}

/** What stands on the keys of one of its layers. */
export function viewsOf(
  { catalog, keymap: { layers } }: Opened,
  index: number,
  /** Legends as on this computer. */
  computer: Computer = US,
): BoardKey[] {
  const context: ViewContext = { catalog, computer, layers, profiles: {} };
  return layers[index].bindings.map((binding, key) => {
    const view = viewBinding(binding, context);
    if (view.kind !== "through") return { view };
    for (let under = index - 1; under >= 0; under -= 1) {
      const below = viewBinding(layers[under].bindings[key], context);
      if (below.kind !== "through") return { view, below };
    }
    return { view };
  });
}
