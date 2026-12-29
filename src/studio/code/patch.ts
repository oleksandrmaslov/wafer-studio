// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorBinding,
  Keymap,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  BUILT_FROM,
  BUILT_TO,
  headerFor,
  readKeymapFile,
  type ReadKeymap,
} from "../model/keymapFile";
import type { Catalog } from "../model/intent";
import { includesIn } from "./beside";
import type { Files } from "./files";
import { closing, mask, type OwnCode } from "./own";

/*
 * Changes a file that somebody has written, and nothing in it that did not change.
 * Their drawings between the layers, their columns and their notes stay. Studio
 * writes a keymap anew only when it cannot do it this way.
 */
interface Span {
  from: number;
  to: number;
}

interface LayerSpan extends Span {
  /** Between the brackets behind `bindings =`. */
  keys: Span[];
  /** What stands in the quotes of its display-name. */
  name?: Span;
  bindingsAt: number;
}

interface Places {
  keymap: Span;
  layers: LayerSpan[];
  reserved: Span[];
}

/** Where the keymap and its layers are. Undefined: not written in the plain way. */
function placesIn(source: string): Places | undefined {
  const masked = mask(source);
  const start = /(?:[A-Za-z_]\w*\s*:\s*)?\bkeymap\s*\{/g;
  const found: Span[] = [];
  for (let hit = start.exec(masked); hit; hit = start.exec(masked)) {
    const open = hit.index + hit[0].length;
    const to = closing(masked, open - 1);
    if (source.slice(hit.index, to).includes("zmk,keymap")) {
      found.push({ from: open, to });
    }
  }
  if (found.length !== 1) return undefined;
  const [keymap] = found;

  const names = shortNames(source);
  const layers: LayerSpan[] = [];
  const reserved: Span[] = [];
  const node = /(?:[A-Za-z_]\w*\s*:\s*)?[\w,.+-]+\s*\{/g;
  node.lastIndex = keymap.from;
  for (let hit = node.exec(masked); hit; hit = node.exec(masked)) {
    if (hit.index >= keymap.to) break;
    const to = closing(masked, hit.index + hit[0].length - 1);
    const text = source.slice(hit.index, to);
    if (/status\s*=\s*"reserved"/.test(text)) {
      reserved.push({ from: hit.index, to });
    } else {
      const layer = layerAt(source, masked, names, { from: hit.index, to });
      if (!layer) return undefined;
      layers.push(layer);
    }
    node.lastIndex = to;
  }
  return layers.length > 0 ? { keymap, layers, reserved } : undefined;
}

/**
 * Words that stand for one whole key, like `___` for `&trans`. Many people write
 * them, because it keeps a layer readable.
 */
function shortNames(source: string): Set<string> {
  const bodies = new Map(
    [
      ...source.matchAll(
        /^[ \t]*#define[ \t]+(\w+)(?:\([^)]*\))?[ \t]+((?:[^\n\\]|\\[\s\S])*)$/gm,
      ),
    ].map(([, name, body]) => [name, body]),
  );
  const keysIn = (body: string, depth = 0): number => {
    if (depth > 5) return NaN;
    let count = (body.match(/&(?=[A-Za-z_])/g) ?? []).length;
    for (const word of body.match(/\b\w+\b/g) ?? []) {
      const next = bodies.get(word);
      if (next !== undefined) count += keysIn(next, depth + 1);
    }
    return count;
  };
  return new Set(
    [...bodies].filter(([, body]) => keysIn(body) === 1).map(([name]) => name),
  );
}

function layerAt(
  source: string,
  masked: string,
  names: ReadonlySet<string>,
  { from, to }: Span,
): LayerSpan | undefined {
  const inside = masked.slice(from, to);
  const start = /(^|[\s;{])bindings\s*=\s*</.exec(inside);
  if (!start) return undefined;
  const open = from + start.index + start[0].length;
  const end = masked.indexOf(">", open);
  // In more than one pair of brackets, or with a calculation in between.
  if (end < 0 || end >= to || !/^\s*;/.test(masked.slice(end + 1, to))) {
    return undefined;
  }
  const starts = [
    ...masked.slice(open, end).matchAll(/&?\b[A-Za-z_]\w*/g),
  ].flatMap(({ 0: word, index }) =>
    word.startsWith("&") || names.has(word) ? [open + index] : [],
  );
  if (masked.slice(open, starts[0] ?? end).trim()) return undefined;
  const keys = starts.map((at, index) => {
    const rest = masked.slice(at, starts[index + 1] ?? end);
    return { from: at, to: at + rest.trimEnd().length };
  });
  const name = /display-name\s*=\s*"([^"]*)"/.exec(source.slice(from, to));
  return {
    bindingsAt: from + start.index + start[1].length,
    from,
    keys,
    name: name
      ? {
          from: from + name.index + name[0].length - 1 - name[1].length,
          to: from + name.index + name[0].length - 1,
        }
      : undefined,
    to,
  };
}

const headersOf = ({ texts }: { texts: string[] }) =>
  texts.flatMap((text) => headerFor(text) ?? []);

const plain = (text: string) => text.replace(/\s+/g, " ").trim();

function isSame(
  one: BehaviorBinding | undefined,
  two: BehaviorBinding | undefined,
): boolean {
  return (
    one !== undefined &&
    two !== undefined &&
    one.behaviorId === two.behaviorId &&
    one.param1 === two.param1 &&
    one.param2 === two.param2
  );
}

export function patchKeymap({
  source,
  written,
  keymap,
  catalog,
  keyCount,
  later,
  room,
}: {
  /** The file as somebody wrote it. */
  source: string;
  /** The same keymap the way Studio writes it. */
  written: Files;
  keymap: Keymap;
  catalog: Catalog;
  keyCount: number | undefined;
  /** Keys that wait for the next firmware. */
  later: OwnCode["later"];
  /** How many layers of room somebody asked for. */
  room: number | undefined;
}): string | undefined {
  const parse = (text: string): ReadKeymap =>
    readKeymapFile(text, keymap, catalog, keyCount);
  try {
    const own = written.keymap.text;
    const [before, after] = [parse(source), parse(own)];
    const [here, there] = [placesIn(source), placesIn(own)];
    if (!here || !there) return undefined;
    const count = before.layers.length;
    if (here.layers.length !== count || after.layers.length < count) {
      return undefined;
    }

    const edits: (Span & { text: string })[] = [];
    const left = new Set<string>();
    for (const [index, layer] of here.layers.entries()) {
      const [was, is] = [before.layers[index], after.layers[index]];
      if (layer.keys.length !== was.bindings.length) return undefined;
      if (plain(was.inside ?? "") !== plain(is.inside ?? "")) return undefined;
      layer.keys.forEach((key, at) => {
        const { bindings, id } = keymap.layers[index];
        const wanted = later.find(
          (entry) => entry.layerId === id && entry.key === at,
        )?.text;
        if (plain(was.texts[at]) === plain(is.texts[at])) return;
        if (!wanted) {
          if (isSame(was.bindings[at], bindings[at])) return;
          if (isSame(was.bindings[at], is.bindings[at])) return;
          // Something of theirs that Studio does not know by this name. A guess
          // has no place in somebody's file, so it stays what it is.
          const ref = /^&(\w+)/.exec(is.texts[at])?.[1] ?? "";
          const isKnown =
            is.bindings[at] !== undefined && !written.guessed.includes(ref);
          if (was.bindings[at] === undefined && !isKnown) {
            left.add(`${index}:${at}`);
            return;
          }
        }
        // The next key stays in its column as long as there is room.
        const next = layer.keys[at + 1]?.from ?? key.to;
        const gap = source.slice(key.to, next);
        const isInLine = gap !== "" && !gap.includes("\n");
        const text = is.texts[at];
        const room = isInLine ? next - key.from : 0;
        edits.push({
          from: key.from,
          text: isInLine ? text.padEnd(Math.max(room, text.length + 1)) : text,
          to: isInLine ? next : key.to,
        });
      });
      const name = keymap.layers[index]?.name;
      if (!name || name === was.name) continue;
      const quoted = name.replace(/["\\]/g, "");
      if (layer.name) edits.push({ ...layer.name, text: quoted });
      else {
        edits.push({
          from: layer.bindingsAt,
          text: `display-name = "${quoted}";\n            `,
          to: layer.bindingsAt,
        });
      }
    }

    // New layers behind the last one, and room for as many as there should be.
    const last = here.layers[count - 1].to;
    const added = there.layers
      .slice(count)
      .map(({ from, to }) => `\n\n        ${own.slice(from, to)}`);
    // A new layer uses up room. More of it only when somebody asked for more.
    const rest = here.reserved.length - added.length;
    const missing = there.reserved
      .slice(0, Math.max(0, (room ?? 0) - Math.max(0, rest)))
      .map(({ from, to }, at) => {
        const node = own.slice(from, to);
        return `\n\n        ${node.replace(/^\w+/, `studio_room_${at + 1}`)}`;
      });
    if (added.length > 0) {
      edits.push({ from: last, text: added.join(""), to: last });
    }
    for (const { from, to } of here.reserved.slice(Math.max(0, rest))) {
      const line = /[ \t]*$/.exec(source.slice(0, from))?.[0].length ?? 0;
      const end = /^[ \t]*\n?/.exec(source.slice(to))?.[0].length ?? 0;
      edits.push({ from: from - line, text: "", to: to + end });
    }
    if (missing.length > 0) {
      const at = here.reserved[Math.max(0, rest) - 1]?.to ?? last;
      edits.push({ from: at, text: missing.join(""), to: at });
    }

    if (written.built) {
      const block = `${BUILT_FROM}\n${written.built}\n${BUILT_TO}`;
      const from = source.indexOf(BUILT_FROM);
      const to = source.indexOf(BUILT_TO, from);
      if (from >= 0 && to > from) {
        edits.push({ from, text: block, to: to + BUILT_TO.length });
      } else {
        const root = mask(source)
          .slice(0, here.keymap.from)
          .search(/\/\s*\{(?![\s\S]*\/\s*\{)/);
        if (root < 0) return undefined;
        edits.push({ from: root, text: `${block}\n\n`, to: root });
      }
    }
    // Only for what is new. How the rest gets its names is their business.
    const lines = new Set(includesIn(source).map(plain));
    const used = edits.flatMap(({ text }) => text.match(/&\w+/g) ?? []);
    const usual = new Set(Object.values(before.layers).flatMap(headersOf));
    const needed = new Set(used.map(headerFor).filter(Boolean));
    const includes = includesIn(own).filter(
      (line) =>
        !lines.has(plain(line)) &&
        !usual.has(line) &&
        (needed.has(line) || written.includes.includes(line)),
    );
    if (includes.length > 0) {
      const all = [...source.matchAll(/^#include[^\n]*\n/gm)];
      const end = all.at(-1);
      const at = end ? end.index + end[0].length : 0;
      edits.push({ from: at, text: `${includes.join("\n")}\n`, to: at });
    }

    let text = source;
    for (const { from, text: next, to } of edits.sort(
      (left, right) => right.from - left.from || right.to - left.to,
    )) {
      text = text.slice(0, from) + next + text.slice(to);
    }

    // It has to say exactly what Studio would have written, or it does not count.
    const result = parse(text);
    const isRight =
      result.layers.length === after.layers.length &&
      result.layers.every(({ bindings, texts }, index) =>
        bindings.every(
          (binding, at) =>
            left.has(`${index}:${at}`) ||
            isSame(binding, keymap.layers[index].bindings[at]) ||
            isSame(binding, after.layers[index].bindings[at]) ||
            plain(texts[at]) === plain(after.layers[index].texts[at]),
        ),
      );
    return isRight ? text : undefined;
  } catch {
    return undefined;
  }
}

/** The .conf with what is missing below. Lines that are there stay as they are. */
export function patchConf(source: string, lines: readonly string[]): string {
  const there = new Set(source.split("\n").map(plain));
  const missing = lines.filter(
    (line) => line.trim() && !there.has(plain(line)),
  );
  if (missing.length === 0) return source;
  return `${[source.trimEnd(), missing.join("\n")].filter(Boolean).join("\n")}\n`;
}
