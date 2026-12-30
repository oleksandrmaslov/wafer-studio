// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  preprocess,
  type Included,
  type Source,
} from "../../studio/model/keymapSource";
import { ZMK_DEFINES } from "./zmk";

/**
 * A repository, wherever it is: on GitHub for the page, on the disk for the crawler.
 *
 * A file of another repository is called `//owner/repo/branch/path`.
 */
export interface Files {
  /** Every file there is. */
  names: ReadonlySet<string>;
  text: (path: string) => Promise<string | undefined>;
  /** `<zmk-helpers/helper.h>`, from the modules that the repository builds with. */
  outside?: (name: string) => Promise<string | undefined>;
}

/** Studio knows what is in these. */
const STOCK =
  /^(dt-bindings\/|zephyr\/|behaviors\.dtsi$|physical_layouts\.dtsi$|layouts\/|input\/processors)/;

const folderOf = (path: string) => path.replace(/[^/]*$/, "");

/** `config/../miryoku/miryoku.h` without the way back. */
function straight(path: string): string {
  const [, root, rest] = /^(\/\/[^/]+\/[^/]+\/[^/]+\/)?(.*)$/.exec(path)!;
  const out: string[] = [];
  for (const part of rest.split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return (root ?? "") + out.join("/");
}

/** The file that an `#include` means. */
function placeOf(
  { names }: Pick<Files, "names">,
  name: string,
  from: string,
  isNear: boolean,
): string | undefined {
  const near = straight(folderOf(from) + name);
  if (isNear && names.has(near)) return near;
  for (const folder of ["config/", "", "config/include/", "include/", "dts/"]) {
    const path = straight(folder + name);
    if (names.has(path)) return path;
  }
  // A path of a computer that was set up in another way. The end of it is right.
  const end = `/${straight(name)}`;
  const known = [...names].filter((path) => path.endsWith(end));
  return known.sort((left, right) => left.length - right.length)[0];
}

export interface Whole extends Source {
  /** All files it is made of, the first one first. */
  parts: string[];
}

/** How often to go and get what is missing. Each time shows what else there is. */
const MOST_ROUNDS = 24;

/** A keymap with everything that it includes. */
export async function gather(
  files: Files,
  path: string,
  defines: readonly string[] = [],
): Promise<Whole | undefined> {
  const texts = new Map<string, string | undefined>();
  /** `helper.h` in a module, by the name in the brackets. */
  const outside = new Map<string, string | undefined>();
  texts.set(path, await files.text(path));
  const start = texts.get(path);
  if (start === undefined) return undefined;

  const before = [
    ...defines.map((name) => `#define ${name} 1`),
    ZMK_DEFINES,
  ].join("\n");
  for (let round = 0; ; round += 1) {
    const missing = new Set<string>();
    const unknown = new Set<string>();
    const parts = new Set([path]);
    const open = (
      name: string,
      from: string,
      isNear: boolean,
    ): Included | undefined => {
      if (!isNear && STOCK.test(name)) return undefined;
      let place = placeOf(files, name, from, isNear);
      if (!place && from.startsWith("//")) {
        const near = straight(folderOf(from) + name);
        // Next to it in the module. Whether it is there shows when it is fetched.
        if (isNear && !(texts.has(near) && texts.get(near) === undefined)) {
          place = near;
        }
      }
      if (!place && !STOCK.test(name)) {
        if (!outside.has(name)) unknown.add(name);
        place = outside.get(name);
      }
      if (!place) return undefined;
      if (!texts.has(place)) missing.add(place);
      const text = texts.get(place);
      if (text === undefined) return undefined;
      parts.add(place);
      return { path: place, text };
    };
    const source = preprocess(start, { before, open, path, steps: 400_000 });
    if ((missing.size === 0 && unknown.size === 0) || round > MOST_ROUNDS) {
      return { ...source, parts: [...parts] };
    }
    await Promise.all([
      ...[...missing].map(async (name) =>
        texts.set(name, await files.text(name)),
      ),
      ...[...unknown].map(async (name) =>
        outside.set(name, await files.outside?.(name)),
      ),
    ]);
  }
}

// ---- The modules of a config ------------------------------------------------------------

/** A repository that a config builds with, from its west.yml. */
export interface Module {
  repo: string;
  branch: string;
}

/**
 * Reads a west.yml. Not all of YAML, only the two lists that these files have: where
 * from, and what.
 */
export function readManifest(text: string): Module[] {
  const lists: Record<string, Record<string, string>[]> = {};
  const defaults: Record<string, string> = {};
  let list = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)#.*$/, "");
    const [, indent, dash, key, value] =
      /^(\s*)(- +)?([\w-]+):\s*(.*?)\s*$/.exec(line) ?? [];
    if (!key) continue;
    const plain = value.replace(/^(["'])(.*)\1$/, "$2");
    if (!dash && !plain && /^(remotes|projects|defaults|self)$/.test(key)) {
      list = key;
      lists[list] ??= [];
    } else if (list === "defaults") defaults[key] = plain;
    else if (dash && (key === "name" || lists[list]?.length === 0)) {
      lists[list]?.push({ [key]: plain, indent });
    } else {
      const last = lists[list]?.[lists[list].length - 1];
      if (last && plain) last[key] ??= plain;
    }
  }
  const baseOf = new Map(
    (lists.remotes ?? []).map((remote) => [remote.name, remote["url-base"]]),
  );
  return (lists.projects ?? []).flatMap((project): Module[] => {
    const base = baseOf.get(project.remote || defaults.remote || "");
    const url =
      project.url ??
      (base && `${base}/${project["repo-path"] ?? project.name}`);
    const repo = /github\.com[/:]([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(
      url ?? "",
    )?.[1];
    if (!repo || /\/(zmk|zephyr)$/.test(repo)) return [];
    return [{ repo, branch: project.revision || defaults.revision || "main" }];
  });
}

/** Where headers are in a module. */
export const MODULE_FOLDERS = ["include/", "dts/", ""];

/** The manifest is at one of these. */
export const MANIFESTS = ["config/west.yml", "west.yml"];
