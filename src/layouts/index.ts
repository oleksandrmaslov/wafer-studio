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
import { keyOf, type Content, type Layout } from "./entry";
import { readLive } from "./live";
import { readKeys } from "./read/picture";
import { SHAPES } from "./read/shape";

/*
 * Layouts that people made for themselves. scripts/layouts/crawl.ts finds them on GitHub
 * and writes the lists here, which are fetched when somebody opens the gallery.
 */

export { byOf, idOf, keyOf, nameOf } from "./entry";
export type { Content, Layout, Trait } from "./entry";

/** Everything the gallery lists, without what is on the keys. */
export async function loadLayouts(): Promise<Layout[]> {
  const found = (await import("./found.json")).default as { layouts: unknown };
  const added = await Promise.all(
    Object.values(import.meta.glob<{ default: Layout }>("./added/*.json")).map(
      async (load) => (await load()).default,
    ),
  );
  const all = found.layouts as Layout[];
  const known = new Set(all.map(keyOf));
  return [...all, ...added.filter((layout) => !known.has(keyOf(layout)))];
}

const contents = new Map<string, Promise<Content>>();
/** What is on its keys, from here or from GitHub. */
export function loadContent(layout: Layout): Promise<Content> {
  const key = keyOf(layout);
  let content = contents.get(key);
  if (!content) {
    content = layout.licence
      ? import("./kept.json").then(
          (kept) =>
            (kept.default.contents as unknown as Record<string, Content>)[key],
        )
      : readLive(layout);
    contents.set(key, content);
    // It may work the next time.
    content.catch(() => contents.delete(key));
  }
  return content;
}

export const linkTo = ({ at, file, licence, repo }: Layout) =>
  `https://github.com/${repo}/blob/${licence ? at : "HEAD"}/${file}`;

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

export function openLayout(layout: Layout, content: Content): Opened {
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

  const { drawn } = content;
  const { board, shape = 0 } = content.board ? content : layout;
  const block =
    drawn?.block ??
    SHAPES.find((known) => known.board === board && known.shape === shape)
      ?.block ??
    [];
  const layers = content.layers.map(([name, keys], id) => ({
    id,
    name,
    bindings: keys.split(" ").map(read),
  }));
  return {
    layout,
    physical: drawn
      ? { name: "", keys: readKeys(drawn.keys) }
      : layoutOf(board ?? "", shape),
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
