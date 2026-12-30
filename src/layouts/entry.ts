// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Found } from "./read/layout";

/*
 * What the gallery knows about a layout before somebody opens it.
 *
 * Some repositories have a licence that lets others copy them. Of those Studio keeps the
 * keys, in kept.json. Most have none, and then the keys are the author's alone. Studio
 * only keeps where they are, and the page reads them from GitHub.
 */

export type Trait = "holds" | "sticky" | "combos" | "mouse";

export interface Layout {
  repo: string;
  file: string;
  /** The commit it was read from. */
  at: string;
  /** A name of its own, when the layout has one. */
  title?: string;
  /** What is switched on in the files, for one of several versions. */
  defines?: string[];
  /** Under which others may copy it, and who it names. */
  licence?: string;
  whose?: string;
  /** The keyboard in Studio with this shape. Otherwise it brings its own. */
  board?: string;
  shape?: number;
  /** How many keys. */
  keys: number;
  /** QWERTY, Colemak … or nothing when it is an order of their own. */
  letters: string;
  has: Trait[];
  combos: number;
  /** Of its repository on GitHub, when the list was made. */
  stars: number;
  /** Their names. */
  layers: string[];
  /** The other files that it is made of. */
  parts: string[];
}

/**
 * What is on the keys, and how a keyboard looks that Studio does not have. Just read, it
 * says itself which one of Studio's it is. Otherwise that stands in the list.
 */
export type Content = Pick<Found, "layers" | "drawn" | "board" | "shape">;

/** The same for a layout from GitHub and one from the disk. */
export function entryOf(
  from: Pick<Layout, "repo" | "file" | "at"> &
    Partial<Pick<Layout, "title" | "defines" | "stars" | "licence" | "whose">>,
  found: Found,
): Layout {
  const { at, defines, file, licence, repo, stars = 0, title, whose } = from;
  return {
    repo,
    file,
    at,
    ...(title ? { title } : {}),
    ...(defines?.length ? { defines } : {}),
    ...(licence ? { licence, whose } : {}),
    ...(found.board ? { board: found.board, shape: found.shape } : {}),
    keys: found.layers[0][1].split(" ").length,
    letters: found.letters,
    has: found.has as Trait[],
    combos: found.combos,
    stars,
    layers: found.layers.map(([name]) => name),
    parts: found.parts.filter((path) => path !== file),
  };
}

/** Whose it is, as on GitHub. */
export const byOf = ({ repo }: Pick<Layout, "repo">) => repo.split("/")[0];

/** What stands in the list. */
export const nameOf = (layout: Pick<Layout, "repo" | "title">) =>
  layout.title ?? byOf(layout);

/** Its name in an address. Somebody with two layouts has both under their repository. */
export function idOf(layout: Layout, all: readonly Layout[]): string {
  const name = nameOf(layout);
  if (all.find((other) => nameOf(other) === name) === layout) return name;
  return layout.defines ? `${name} ${layout.letters}` : layout.repo;
}

/** One and the same, wherever it comes from. */
export const keyOf = ({
  defines = [],
  file,
  repo,
}: Pick<Layout, "repo" | "file" | "defines">) =>
  [repo, file, ...defines].join(" ");
