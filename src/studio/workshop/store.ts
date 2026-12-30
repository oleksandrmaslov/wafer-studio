// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ViewContext } from "../model/view";
import type { StudioModel } from "../useStudio";
import {
  withNodes,
  writeDevicetree,
  type Devicetree,
  type WriteOptions,
} from "./devicetree";
import {
  isBehavior,
  missing,
  nameOf,
  readRecipes,
  storeRecipes,
  type Recipe,
  type Words,
} from "./model";
import { namesOf } from "./tuning";

/**
 * Everything built for one keyboard, for whoever writes a file: the exported
 * `.keymap` can put `nodes` in front of its keymap, add `includes` on top and
 * `sensors` into the layers.
 */
export function workshopFor(serial: string | undefined) {
  const recipes = readRecipes(serial);
  return {
    recipes,
    write(context: ViewContext, options?: WriteOptions): Devicetree {
      const words = makeWords(context, recipes);
      // The Firmware tab has named them after your keys. A second name for the
      // same thing would be a change that nobody has made.
      const named = recipes.every(({ node }) => node)
        ? recipes
        : withNodes(recipes, words);
      return writeDevicetree(named, { ...words, recipes: named }, options);
    },
  };
}

export const makeWords = (
  context: ViewContext,
  recipes: readonly Recipe[],
  keyLabel: Words["keyLabel"] = (position) => String(position),
): Words => ({ context, recipes, keyLabel });

/**
 * open     something is missing
 * new      complete, not copied yet
 * copied   its code has been taken, and the firmware does not report it (yet)
 * changed  not what was copied any more
 * there    the keyboard has it
 */
export type RecipeState = "open" | "new" | "copied" | "changed" | "there";

export function stateOf(recipe: Recipe, words: Words): RecipeState {
  if (missing(recipe, words)) return "open";
  const now = writeDevicetree([recipe], words).text;
  const names = namesInStudio(recipe, words);
  const isThere =
    isBehavior(recipe) &&
    Object.values(words.context.catalog.behaviors).some(({ displayName }) =>
      names.includes(displayName),
    );
  if (recipe.sentText !== undefined && recipe.sentText !== now)
    return "changed";
  if (isThere) return "there";
  return recipe.isSent ? "copied" : "new";
}

/** What the keyboard will call it when it reports it. */
export function namesInStudio(recipe: Recipe, words: Words): string[] {
  return recipe.kind === "hold-tap" ? namesOf(recipe) : [nameOf(recipe, words)];
}

/** The recipes of this keyboard, kept in the browser. */
export function useWorkshop(studio: StudioModel) {
  const { context, reading, boardKeys, boardLayer } = studio;
  const serial = studio.connection.device?.serial;
  const [recipes, setRecipes] = useState<Recipe[]>(() => readRecipes(serial));
  const owner = useRef(serial);

  useEffect(() => {
    if (owner.current === serial) return;
    owner.current = serial;
    setRecipes(readRecipes(serial));
  }, [serial]);

  // Named after the first layer, because that is what a finger knows.
  const labels = useRef<string[]>([]);
  if (boardLayer === 0 && !studio.preview) {
    labels.current = boardKeys.map(({ view }) => view.main);
  }
  const keyLabel = useCallback(
    (position: number) => labels.current[position] || `key ${position}`,
    [],
  );
  const words = useMemo(
    () => makeWords(context, recipes, keyLabel),
    // The labels change with the keymap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [context, keyLabel, recipes, reading],
  );

  // Whoever shows the files hears of it at once, so it is not done while React
  // renders. Two changes in a row build on each other.
  const latest = useRef(recipes);
  latest.current = recipes;
  const change = useCallback(
    (make: (recipes: Recipe[]) => Recipe[]) => {
      const next = make(latest.current);
      latest.current = withNodes(next, makeWords(context, next, keyLabel));
      storeRecipes(serial, latest.current);
      setRecipes(latest.current);
    },
    [context, keyLabel, serial],
  );

  return { recipes, words, change };
}
