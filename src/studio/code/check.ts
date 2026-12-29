// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { REFS, usageFromName } from "../model/keymapFile";
import {
  bindingsOf,
  everyNode,
  parseTree,
  preprocess,
  textOf,
  type Node,
} from "../model/keymapSource";

/*
 * Looks for what would break the build, before anybody builds. Brackets,
 * semicolons, names, how many values a behavior takes, names of keys, and
 * numbers of keys and layers. The build itself has the last word.
 */

interface Token {
  text: string;
  line: number;
}

function tokensOf(source: string): Token[] {
  const out: Token[] = [];
  let line = 1;
  const pattern =
    /\n|\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|^[ \t]*#[ \t]*(?:include|define|undef|if|ifdef|ifndef|else|elif|endif|pragma|error|warning)\b(?:[^\n\\]|\\[\s\S])*|&?[A-Za-z0-9_#][\w,.+?#-]*|\S/gm;
  for (const [text] of source.replace(/\r\n?/g, "\n").matchAll(pattern)) {
    const isSpoken =
      text !== "\n" &&
      !/^(\/\*|\/\/)/.test(text) &&
      !/^[ \t]*#[ \t]*[a-z]+\b(?!-)/.test(text);
    if (isSpoken) out.push({ text, line });
    line += text.split("\n").length - 1;
  }
  return out;
}

/** Brackets and semicolons. Says each thing once, where it is. */
export function checkShape(source: string): string[] {
  const tokens = tokensOf(source);
  const problems: string[] = [];
  let at = 0;

  const body = (open?: Token) => {
    /** The statement so far. */
    let words: Token[] = [];
    let hasValue = false;
    let angle: Token | undefined;
    let round = 0;
    const missing = () => {
      const last = words[words.length - 1];
      problems.push(`Line ${last.line}: a ; is missing at the end.`);
      words = [];
      hasValue = false;
    };
    for (; at < tokens.length; ) {
      const token = tokens[at];
      const { text } = token;
      if (angle) {
        if (text === ">") angle = undefined;
        else if (text === "(") round += 1;
        else if (text === ")") round -= 1;
        else if ("{};".includes(text) || text === "=") {
          problems.push(`Line ${angle.line}: this < is not closed with >.`);
          angle = undefined;
          continue;
        }
        words.push(token);
        at += 1;
        continue;
      }
      if (round > 0) {
        if (text === "(") round += 1;
        if (text === ")") round -= 1;
        words.push(token);
        at += 1;
        // A macro that stands alone needs no semicolon.
        if (round === 0 && !hasValue) words = [];
        continue;
      }
      if (text === "(") {
        round += 1;
        words.push(token);
        at += 1;
      } else if (text === "<") {
        angle = token;
        words.push(token);
        at += 1;
      } else if (text === "=") {
        // The name in front of it belongs to the next statement.
        if (hasValue) {
          const name = words.pop();
          missing();
          if (name) words = [name];
        }
        hasValue = true;
        words.push(token);
        at += 1;
      } else if (text === ";") {
        words = [];
        hasValue = false;
        at += 1;
      } else if (text === "{") {
        if (hasValue) {
          const name = words.pop();
          if (words.length > 0) missing();
          if (name) words = [name];
        }
        words = [];
        hasValue = false;
        at += 1;
        body(token);
        if (tokens[at]?.text === ";") at += 1;
        else {
          const last = tokens[at - 1] ?? token;
          problems.push(`Line ${last.line}: a ; is missing after }.`);
        }
      } else if (text === "}") {
        if (words.length > 0) missing();
        if (!open) problems.push(`Line ${token.line}: this } closes nothing.`);
        at += 1;
        if (open) return;
      } else {
        words.push(token);
        at += 1;
      }
    }
    if (angle)
      problems.push(`Line ${angle.line}: this < is not closed with >.`);
    if (open) problems.push(`Line ${open.line}: this { is never closed.`);
  };
  body();
  return [...new Set(problems)];
}

/** How many values each of ZMK's own takes. */
const CELLS: Readonly<Record<string, number>> = {
  kp: 1,
  trans: 0,
  none: 0,
  kt: 1,
  sk: 1,
  gresc: 0,
  mo: 1,
  tog: 1,
  to: 1,
  sl: 1,
  mt: 2,
  lt: 2,
  sys_reset: 0,
  bootloader: 0,
  studio_unlock: 0,
  caps_word: 0,
  key_repeat: 0,
  soft_off: 0,
  mkp: 1,
  mmv: 1,
  msc: 1,
  out: 1,
  ext_power: 1,
  macro_tap: 0,
  macro_press: 0,
  macro_release: 0,
  macro_pause_for_release: 0,
  macro_tap_time: 1,
  macro_wait_time: 1,
  macro_param_1to1: 0,
  macro_param_1to2: 0,
  macro_param_2to1: 0,
  macro_param_2to2: 0,
  inc_dec_kp: 2,
};
const KEYS_FIRST = new Set(["kp", "kt", "sk", "mt"]);
const KEYS_SECOND = new Set(["mt", "lt"]);
const LAYERS_FIRST = new Set(["mo", "tog", "to", "sl", "lt"]);

export interface Around {
  keyCount: number;
  layerCount: number;
  /** What this firmware has besides, as it is written in a file. */
  known: ReadonlySet<string>;
  /** What the Firmware tab puts next to it. */
  built?: string;
}

const numbersOf = (value: string | undefined) =>
  (value?.match(/-?\d+/g) ?? []).map(Number);

/** Names and numbers. Only for code whose brackets are right. */
export function checkNames(source: string, around: Around): string[] {
  const problems: string[] = [];
  const file = preprocess(source);
  const root = parseTree(file.text);
  const nodes = everyNode(root);
  const lines = source.split(/\r\n?|\n/);
  const lineOf = (words: string) => {
    const index = lines.findIndex((line) => line.includes(words));
    return index < 0 ? "" : `Line ${index + 1}: `;
  };
  // Then a name can come from a file that is not here.
  const isWhole = file.elsewhere.length === 0;

  const cells = new Map<string, number | undefined>();
  for (const ref of Object.values(REFS)) cells.set(ref, CELLS[ref]);
  for (const [ref, count] of Object.entries(CELLS)) cells.set(ref, count);
  around.known.forEach((ref) => cells.has(ref) || cells.set(ref, undefined));

  const own = new Map<string, Node>();
  for (const node of nodes) {
    for (const label of node.labels) {
      if (own.has(label)) {
        problems.push(
          `${lineOf(`${label}:`)}the name ${label} is there twice.`,
        );
      }
      own.set(label, node);
      const count = node.props.get("#binding-cells");
      cells.set(label, count === undefined ? undefined : numbersOf(count)[0]);
    }
  }
  if (around.built) {
    for (const [, label] of around.built.matchAll(/(\w+)\s*:\s*\w+\s*\{/g)) {
      if (own.has(label)) {
        problems.push(
          `${lineOf(`${label}:`)}${label} is already in the Firmware tab. Leave the block between its two comments as it is, or take another name.`,
        );
      }
    }
    for (const [, label, count] of around.built.matchAll(
      /(\w+)\s*:\s*\w+\s*\{[^{}]*?#binding-cells\s*=\s*<(\d)>/g,
    )) {
      cells.set(label, Number(count));
    }
  }

  const isMacro = (word: string) =>
    file.macros.has(word) || /^MACRO_PLACEHOLDER$/.test(word);
  const checkKey = (word: string, where: string) => {
    if (usageFromName(word) !== undefined || isMacro(word)) return;
    if (!isWhole || /\(.*[a-z]{2}/.test(word)) return;
    problems.push(`${where}${word} is not a name of a key in ZMK.`);
  };

  for (const node of nodes) {
    const kind = textOf(node, "compatible") ?? "";
    for (const prop of ["bindings", "sensor-bindings"]) {
      const value = node.props.get(prop);
      if (value === undefined) continue;
      for (const [name, ...values] of bindingsOf(value)) {
        const call = `&${[name, ...values].join(" ")}`;
        const where = lineOf(`&${name}`);
        if (!cells.has(name)) {
          if (isWhole) {
            problems.push(
              `${where}&${name} is not defined. Define it in this file, or use what the keyboard has.`,
            );
          }
          continue;
        }
        // A hold-tap names behaviors without their values, a knob adds its own.
        if (kind === "zmk,behavior-hold-tap" || prop === "sensor-bindings")
          continue;
        if (/^zmk,behavior-sensor/.test(kind)) continue;
        const count = cells.get(name);
        if (count !== undefined && values.length !== count) {
          problems.push(
            `${lineOf(call) || where}"${call}" has ${values.length} ${values.length === 1 ? "value" : "values"}, &${name} takes ${count}.`,
          );
          continue;
        }
        const line = lineOf(call) || where;
        if (KEYS_FIRST.has(name)) checkKey(values[0], line);
        if (KEYS_SECOND.has(name)) checkKey(values[1], line);
        if (LAYERS_FIRST.has(name) && /^\d+$/.test(values[0])) {
          if (Number(values[0]) >= around.layerCount) {
            problems.push(
              `${line}there is no layer ${values[0]}. The layers are 0 to ${around.layerCount - 1}.`,
            );
          }
        }
      }
    }
    if (kind.startsWith("zmk,behavior-") && !node.props.has("#binding-cells")) {
      problems.push(
        `${lineOf(`${node.name} {`)}${node.name} needs #binding-cells.`,
      );
    }
    for (const key of [
      ...numbersOf(node.props.get("key-positions")),
      ...numbersOf(node.props.get("hold-trigger-key-positions")),
    ]) {
      if (key >= around.keyCount || key < 0) {
        problems.push(
          `${lineOf(`${node.name} {`)}there is no key ${key}. The keys are 0 to ${around.keyCount - 1}.`,
        );
      }
    }
    if (node.props.has("key-positions") && !node.props.has("bindings")) {
      problems.push(
        `${lineOf(`${node.name} {`)}the combo ${node.name} has no bindings.`,
      );
    }
    for (const prop of ["layers", "if-layers", "then-layer"]) {
      if (prop === "layers" && !node.props.has("key-positions")) continue;
      for (const layer of numbersOf(node.props.get(prop))) {
        if (layer >= around.layerCount) {
          problems.push(
            `${lineOf(`${node.name} {`)}there is no layer ${layer}. The layers are 0 to ${around.layerCount - 1}.`,
          );
        }
      }
    }
  }
  return [...new Set(problems)];
}

export function checkConf(conf: string): string[] {
  return conf
    .split(/\r\n?|\n/)
    .flatMap((line, index) =>
      /^\s*(#.*|CONFIG_\w+=\S.*)?$/.test(line)
        ? []
        : [
            `.conf, line ${index + 1}: "${line.trim()}" is not CONFIG_NAME=value.`,
          ],
    );
}
