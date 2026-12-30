// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { BUILT_FROM, BUILT_TO, HEAD_MARK } from "../model/keymapFile";
import {
  everyNode,
  parseTree,
  preprocess,
  textOf,
  type Node,
} from "../model/keymapSource";

/*
 * What stands in the file and not on the keyboard.
 *
 * A keyboard only tells its layers. Macros, combos, own behaviors, defines and
 * the .conf live in files. Studio keeps them here, per keyboard, exactly as they
 * were written, and puts the layers from the board next to them. So there is one
 * truth for each part, and the file always has both.
 */
export interface OwnCode {
  head: string;
  /** Lines of the .conf file. */
  conf: string;
  /** Keys that use what only the next firmware has. */
  later: { layerId: number; key: number; text: string }[];
  /** Lines inside a layer, like sensor-bindings. */
  inside: { layerId: number; text: string }[];
  /**
   * Keys of the file that this firmware was built without, such as lights or
   * Bluetooth. The keyboard has nothing there, the file keeps them.
   */
  absent?: { layerId: number; key: number; text: string }[];
  /** Room for more layers, wanted for the next firmware. */
  spare?: number;
  /** The firmware that was there when the files went out, see useNewFirmware. */
  seen?: string;
  /** What the files are called on GitHub. */
  names?: { keymap: string; conf: string };
  /** The files went out and nothing has come back yet. */
  isSent?: boolean;
}

export const NOTHING: OwnCode = { head: "", conf: "", later: [], inside: [] };

const MOST_STEPS = 20;
const slot = (serial: string | undefined) => `wafer.code.${serial ?? "none"}`;

interface Kept {
  now: OwnCode;
  before: OwnCode[];
  /** What the firmware had in it when it was taken over from there. */
  from?: { crc32: number; head: string; conf: string };
}

/**
 * What stands around the keymap in the file that the keyboard itself carries.
 * Undefined when somebody has written on here since: that is newer.
 */
export function takenOver(
  { before, from, now }: Kept,
  crc32: number,
  next: Pick<OwnCode, "head" | "conf" | "inside" | "absent">,
): Kept | undefined {
  if (from?.crc32 === crc32) return undefined;
  const { conf, head } = next;
  const isTouched = from
    ? now.head !== from.head || now.conf !== from.conf
    : Boolean(now.head || now.conf);
  if (isTouched && (now.head !== head || now.conf !== conf)) return undefined;
  return { before, from: { conf, crc32, head }, now: { ...now, ...next } };
}

export function readOwn(serial: string | undefined): Kept {
  try {
    const raw = localStorage.getItem(slot(serial));
    if (raw) return JSON.parse(raw) as Kept;
  } catch {
    // Then there is nothing.
  }
  return { now: NOTHING, before: [] };
}

export function storeOwn(serial: string | undefined, kept: Kept) {
  try {
    localStorage.setItem(
      slot(serial),
      JSON.stringify({ ...kept, before: kept.before.slice(-MOST_STEPS) }),
    );
  } catch {
    // It lasts as long as the page.
  }
}

/**
 * What the file calls a behavior, by the name that the keyboard says:
 * `email: my_macro { display-name = "My mail"; }` is &email.
 */
export function refsIn(roots: readonly Node[]): Map<string, string> {
  const refs = new Map<string, string>();
  for (const node of roots.flatMap(everyNode)) {
    const [label] = node.labels;
    const isBehavior = [...node.props.keys()].some((prop) =>
      /^#(sensor-)?binding-cells$/.test(prop),
    );
    if (label && isBehavior) {
      refs.set(textOf(node, "display-name") ?? node.name, label);
    }
  }
  return refs;
}

export function refsOf(head: string): Map<string, string> {
  try {
    return refsIn([parseTree(preprocess(head).text)]);
  } catch {
    // Not readable. Then the names are guessed as before.
    return new Map();
  }
}

/** Comments and strings become blanks, so that places stay the same. */
export function mask(text: string): string {
  return text.replace(
    /"(?:[^"\\\n]|\\.)*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (found) => found.replace(/[^\n]/g, " "),
  );
}

/** The place behind the bracket that closes this one. */
export function closing(masked: string, open: number): number {
  let depth = 0;
  for (let index = open; index < masked.length; index += 1) {
    if (masked[index] === "{") depth += 1;
    else if (masked[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        const rest = /^\s*;/.exec(masked.slice(index + 1));
        return index + 1 + (rest?.[0].length ?? 0);
      }
    }
  }
  return masked.length;
}

export interface Parts {
  /** Without the keymap, without what Studio writes by itself. */
  head: string;
  /** The part from the Firmware tab, as it stands there. */
  built?: string;
}

/** Takes the keymap and everything that Studio writes by itself out of a file. */
export function splitSource(
  source: string,
  known: ReadonlySet<string> = new Set(),
): Parts {
  let text = source.replace(/\r\n?/g, "\n");
  const first = /^\s*\/\*[\s\S]*?\*\//.exec(text)?.[0];
  if (first?.includes(HEAD_MARK)) text = text.slice(first.length);

  let built: string | undefined;
  const from = text.indexOf(BUILT_FROM);
  const to = text.indexOf(BUILT_TO, from);
  if (from >= 0 && to > from) {
    built = text.slice(from + BUILT_FROM.length, to).trim();
    text = text.slice(0, from) + text.slice(to + BUILT_TO.length);
  }

  const start = /(?:[A-Za-z_]\w*\s*:\s*)?\bkeymap\s*\{/g;
  let masked = mask(text);
  for (let found = start.exec(masked); found; found = start.exec(masked)) {
    const end = closing(masked, found.index + found[0].length - 1);
    if (!text.slice(found.index, end).includes("zmk,keymap")) continue;
    text = text.slice(0, found.index) + text.slice(end);
    masked = mask(text);
    start.lastIndex = found.index;
  }
  // A root node that only had the keymap in it.
  text = text.replace(/\/\s*\{\s*\}\s*;/g, "");

  return {
    built,
    head: text
      .split("\n")
      .filter((line) => !known.has(line.trim()))
      .join("\n")
      .replace(/[ \t]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  };
}
