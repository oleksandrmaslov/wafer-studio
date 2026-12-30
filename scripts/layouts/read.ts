// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  byOf,
  entryOf,
  type Content,
  type Layout,
} from "../../src/layouts/entry";
import { readLayout, type Found } from "../../src/layouts/read/layout";
import { keymapsIn } from "../../src/layouts/read/keymaps";
import { isLicenceFile, readLicence } from "../../src/layouts/read/licence";
import { boardName, picturePaths } from "../../src/layouts/read/picture";
import type { Clone, Disk } from "./disk";

/** Somebody with hundreds of keymaps is a generator. */
const MOST_FILES = 60;

export interface Read {
  layout: Layout;
  content: Content;
  /** Every key of every layer, to compare it with others. */
  tokens: string[][];
}

const isSaying = (token: string) => token !== "-" && token !== ".";
const amountOf = ({ layers }: Pick<Found, "layers">) =>
  layers.reduce(
    (sum, [, keys]) => sum + keys.split(" ").filter(isSaying).length,
    0,
  );

/** Pictures of keyboards, by the name of the keyboard. They are from all repositories. */
export type Pictures = Map<string, string[]>;

export async function addPictures(clone: Clone, pictures: Pictures) {
  for (const path of picturePaths(clone.names, "").other) {
    if (!/key_physical_attrs/.test((await clone.text(path)) ?? "")) continue;
    const name = boardName(path);
    const known = pictures.get(name) ?? [];
    known.push(`//${clone.repo}/${clone.at}/${path}`);
    pictures.set(name, known);
  }
}

export async function readFile(
  clone: Clone,
  file: string,
  more: Pick<Layout, "stars"> & Partial<Pick<Layout, "title" | "defines">>,
  pictures: Pictures = new Map(),
): Promise<Read> {
  const { named, other } = picturePaths(clone.names, file);
  const found = await readLayout(clone, file, {
    defines: more.defines,
    // The same keyboard in the repository of somebody else is as good.
    pictures: {
      named: [...named, ...(pictures.get(boardName(file)) ?? [])],
      other,
    },
  });
  const licenceFile = [...clone.names].find(isLicenceFile);
  const licence = readLicence(
    licenceFile && (await clone.text(licenceFile)),
    (await clone.text(file)) ?? "",
  );
  return {
    layout: entryOf(
      {
        ...more,
        repo: clone.repo,
        file,
        at: clone.at,
        licence: licence?.name,
        whose: licence?.whose,
      },
      found,
    ),
    content: { layers: found.layers, drawn: found.drawn },
    tokens: found.layers.map(([, keys]) => keys.split(" ")),
  };
}

/**
 * The one keymap of a repository that says most about its owner. Many people have one
 * for each keyboard. When the others are made of it, it is that one.
 */
export async function readBest(
  disk: Disk,
  repo: string,
  stars: number,
  pictures: Pictures,
  onProblem: (file: string, why: string) => void = () => undefined,
): Promise<Read | undefined> {
  const clone = await disk.open(repo);
  const all: Read[] = [];
  const base = new Map<string, number>();
  for (const file of keymapsIn(clone.names).slice(0, MOST_FILES)) {
    try {
      const read = await readFile(clone, file, { stars }, pictures);
      all.push(read);
      for (const part of read.layout.parts) {
        base.set(part, (base.get(part) ?? 0) + 1);
      }
    } catch (error) {
      onProblem(file, error instanceof Error ? error.message : String(error));
    }
  }
  const rank = ({ content, layout }: Read) =>
    (base.get(layout.file) ?? 0) * 1_000_000 +
    (/old|proto|back?up|bkup|bak|copy|example|sample|test/i.test(layout.file)
      ? 0
      : 100_000) +
    amountOf(content);
  return all.sort((left, right) => rank(right) - rank(left))[0];
}

// ---- Copies ----------------------------------------------------------------------------

/** How much of two layouts is the same, from 0 to 1. */
export function likeness(left: Read, right: Read): number {
  if (left.layout.keys !== right.layout.keys) return 0;
  let same = 0;
  let all = 0;
  const count = Math.max(left.tokens.length, right.tokens.length);
  for (let layer = 0; layer < count; layer += 1) {
    const [one, two] = [left.tokens[layer], right.tokens[layer]];
    for (let key = 0; key < left.layout.keys; key += 1) {
      const [a, b] = [one?.[key] ?? "-", two?.[key] ?? "-"];
      if (!isSaying(a) && !isSaying(b)) continue;
      all += 1;
      if (a === b) same += 1;
    }
  }
  return all === 0 ? 1 : same / all;
}

/** From here on it is the same layout with other shortcuts in it. */
const A_COPY = 0.8;
/** Or a keyboard almost as it came. */
const AS_IT_CAME = 0.7;
/** Who sells keyboards has a repository for each. */
const MOST_OF_ONE = 3;

/** Leaves the first of each that are alike. */
export function withoutCopies(
  reads: readonly Read[],
  stock: readonly Read[],
  /** It stays, whatever it is like. */
  isSafe: (layout: Layout) => boolean,
): { kept: Read[]; copies: number } {
  const kept: Read[] = [];
  let copies = 0;
  for (const read of reads) {
    const by = byOf(read.layout);
    const isCopy =
      stock.some((other) => likeness(read, other) >= AS_IT_CAME) ||
      kept.some((other) => likeness(read, other) >= A_COPY) ||
      kept.filter(({ layout }) => byOf(layout) === by).length >= MOST_OF_ONE;
    if (isCopy && !isSafe(read.layout)) copies += 1;
    else kept.push(read);
  }
  return { kept, copies };
}
