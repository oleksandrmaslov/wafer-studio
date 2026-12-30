// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useMemo, useState } from "react";
import type { Opened } from "../../layouts";
import { nameOf, viewsOf } from "../../layouts";
import { adapt, MORE, type Adapted, type Target } from "../../layouts/adapt";
import type { BoardKey } from "../desk";
import { writeIntent, type Intent } from "../model/intent";
import { bindingText, readBindingText } from "../model/keymapFile";
import { read } from "../model/reach";
import { readGrid } from "../model/ready";
import { viewIntent, type ViewContext } from "../model/view";
import type { StudioModel } from "../useStudio";

/** What is written onto the keyboard. */
export interface Plan {
  title: string;
  keys: { layer: number; key: number; binding: string }[];
  newLayers: string[];
  renames: { layer: number; name: string }[];
  /** The layer to look at first. */
  open: number;
}

const NOT_THERE =
  "It is something they built into their firmware, and yours does not have it.";
const BLANK = { id: -1, name: "", bindings: [] };

/** Their layers, the ones that are held first. Without a way in they are not worth it. */
function byNeed({ catalog, keymap }: Opened): number[] {
  const { intents, paths } = read(keymap, catalog);
  const all = intents.map((_, of) => of);
  const far = (of: number) =>
    (paths[of]?.length ?? 0) * 2 +
    (paths[of]?.some(({ mode }) => mode !== "hold") ? 1 : 0);
  const open = all.filter((of) => paths[of]);
  const shut = all.filter((of) => !paths[of]);
  return [
    ...open.sort((left, right) => far(left) - far(right) || left - right),
    // One alone is mostly the one that two others open together.
    ...(shut.length === 1 ? shut : []),
  ];
}

/** Somebody's layout on the keyboard that is connected, as far as it goes. */
export function useAdapt(studio: StudioModel, from: Opened) {
  const { catalog, computer, editor, keymap, keysOf, reading } = studio;
  const { layout } = editor;
  const count = from.keymap.layers.length;
  /** The own layers, and how many more there is room for. */
  const mine = keymap?.layers.length ?? 1;
  const free = keymap?.availableLayers ?? 0;

  const [wanted, setWanted] = useState<ReadonlySet<number>>(
    () => new Set(byNeed(from).slice(0, mine + free)),
  );
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  /** With the own first layer all of theirs are new ones. */
  const room = wanted.has(0) ? mine + free : 1 + free;

  /** The text of a key for this keyboard. Their layer `of` is the layer `at` here. */
  const textOf = useCallback(
    (intent: Intent, at: (of: number) => number) => {
      const binding = writeIntent(intent, from.catalog);
      if (!binding) return undefined;
      const of =
        intent.kind === "layer"
          ? intent.layerId
          : intent.kind === "hold-tap" && intent.hold.kind === "layer"
            ? intent.hold.layerId
            : undefined;
      const layers =
        of === undefined
          ? []
          : [...Array<typeof BLANK>(at(of)).fill(BLANK), { ...BLANK, id: of }];
      return bindingText(binding, from.catalog, layers);
    },
    [from.catalog],
  );
  const { can, whyNot } = useMemo(() => {
    const known = new Map<string, string>();
    /** Empty when this firmware can do it. */
    const reasonFor = (intent: Intent): string => {
      const text = textOf(intent, () => 0);
      if (text === undefined || !keymap) return "Your keyboard can't do that.";
      let reason = known.get(text);
      if (reason === undefined) {
        const binding = readBindingText(text, keymap, catalog);
        reason = binding ? editor.refusal(binding) ?? "" : NOT_THERE;
        known.set(text, reason);
      }
      return reason;
    };
    return {
      can: (intent: Intent) => reasonFor(intent) === "",
      whyNot: reasonFor,
    };
  }, [catalog, editor, keymap, textOf]);

  const grid = useMemo(
    () => (layout ? readGrid(reading, layout) : undefined),
    [layout, reading],
  );
  const result = useMemo<Adapted | undefined>(() => {
    if (!layout || !grid) return undefined;
    const target: Target = {
      physical: layout,
      grid,
      computer,
      base: reading.intents[0],
      room,
      can,
    };
    return adapt(from, target, wanted, off);
  }, [can, computer, from, grid, layout, off, reading, room, wanted]);

  // ---- What stands on the keys -----------------------------------------------------------

  const context = useMemo<ViewContext>(
    () => ({
      catalog: from.catalog,
      computer,
      profiles: {},
      layers: [...from.keymap.layers, { id: MORE, name: "More", bindings: [] }],
    }),
    [computer, from],
  );
  const viewOf = useCallback(
    (intent: Intent) => viewIntent(intent, context),
    [context],
  );
  const theirs = useMemo(
    () => from.keymap.layers.map((_, of) => viewsOf(from, of, computer)),
    [computer, from],
  );
  /** A layer of the result, with what stays of the own first one. */
  const keysAt = useCallback(
    (index: number): BoardKey[] => {
      const own = keysOf(0);
      const base = own.map((entry, key) => {
        const changed = result?.layers[0].keys.get(key);
        return changed ? { view: viewOf(changed.intent) } : entry;
      });
      if (index === 0 || !result) return base;
      return base.map(({ view: below }, key) => {
        const view = viewOf(
          result.layers[index].keys.get(key)?.intent ?? { kind: "through" },
        );
        return view.kind === "through" ? { view, below } : { view };
      });
    },
    [keysOf, result, viewOf],
  );

  // ---- What would be written --------------------------------------------------------------------

  const build = useCallback((): Plan | undefined => {
    if (!result || !keymap) return undefined;
    const isAll = wanted.has(0);
    const at = (index: number) =>
      index === 0 ? 0 : isAll ? index : mine + index - 1;
    const indexOf = (of: number) =>
      at(
        Math.max(
          0,
          result.layers.findIndex((layer) => layer.of === of),
        ),
      );
    const cut = (name: string) =>
      name.slice(0, (keymap.maxLayerNameLength || 21) - 1);

    const keys = result.layers.flatMap(({ keys: changed }, index) => {
      const layer = at(index);
      const written = [...changed].flatMap(([key, { intent }]) => {
        const binding = textOf(intent, indexOf);
        return binding ? [{ layer, key, binding }] : [];
      });
      // Nothing of a layer that is replaced shows through.
      const rest =
        index > 0 && layer < mine
          ? keymap.layers[layer].bindings.flatMap((_, key) =>
              changed.has(key) || !studio.shape.keys[key]
                ? []
                : [{ layer, key, binding: "&trans" }],
            )
          : [];
      return [...written, ...rest];
    });
    const names = result.layers.map(({ name }, index) => ({
      layer: at(index),
      name: cut(name),
    }));
    return {
      title: `Layout by ${nameOf(from.layout)}`,
      keys,
      newLayers: names
        .filter(({ layer }) => layer >= mine)
        .map(({ name }) => name),
      renames: names.filter(
        ({ layer, name }) =>
          (layer > 0 || isAll) &&
          layer < mine &&
          keymap.layers[layer].name !== name,
      ),
      open: isAll ? 0 : mine,
    };
  }, [from, keymap, mine, result, studio.shape, textOf, wanted]);

  const flip = <T>(set: ReadonlySet<T>, one: T) => {
    const next = new Set(set);
    if (!next.delete(one)) next.add(one);
    return next;
  };
  return {
    build,
    count,
    keysAt,
    result,
    room,
    theirs,
    viewOf,
    wanted,
    whyNot,
    flipLayer: (of: number) => setWanted(flip(wanted, of)),
    flipRule: (id: string) => setOff(flip(off, id)),
  };
}
