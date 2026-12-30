// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * As much of the C preprocessor and of devicetree as a .keymap file needs.
 *
 * People write macros for home row mods, numbers for layers and #ifdef for the
 * variants of a board. All of that is worked out here. What comes from a file that
 * is not here stays as it is written and gets reported.
 */

export class UnreadableKeymap extends Error {}

interface Macro {
  /** Undefined for a plain constant. */
  params?: string[];
  isVariadic: boolean;
  body: string;
}
export type Macros = ReadonlyMap<string, Macro>;

export interface Source {
  text: string;
  macros: Macros;
  /** Files it is put together from that are not here. */
  elsewhere: string[];
  /** Conditions nobody can answer from this file alone. */
  open: string[];
}

/** Another file. `path` is its name for the files that it includes itself. */
export interface Included {
  path: string;
  text: string;
}
export interface Surroundings {
  /** Where the source is, for the files next to it. */
  path?: string;
  /** `#define` lines that count before the first line. */
  before?: string;
  /** The file behind an `#include`. `isNear` for one in quotes. */
  open?: (name: string, from: string, isNear: boolean) => Included | undefined;
  /** How much the macros may do. A file with others behind it needs more. */
  steps?: number;
}

const NAME = /[A-Za-z_]\w*/y;
const MOST_STEPS = 20_000;
const MOST_FILES = 400;
const MOST_TEXT = 2_000_000;

/** Comments out, lines that go on put together. Strings stay untouched. */
function tidy(source: string): string {
  return source
    .replace(/\r\n?/g, "\n")
    .replace(/\\\n/g, " ")
    .replace(/"(?:[^"\\\n]|\\.)*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (found) =>
      found.startsWith('"') ? found : found.replace(/[^\n]+/g, " "),
    );
}

export function preprocess(
  source: string,
  { before, open: find, path = "", steps = MOST_STEPS }: Surroundings = {},
): Source {
  const macros = new Map<string, Macro>();
  const elsewhere: string[] = [];
  const open: string[] = [];
  const budget = { steps: 0, most: steps };
  /** Files that say they count only once. */
  const once = new Set<string>();
  let files = 0;
  /** For each #if around us: does this part count, and has one counted yet? */
  const nest: { isOn: boolean; isDone: boolean }[] = [];
  let out = "";
  let waiting = "";
  const flush = () => {
    out += expand(waiting, macros, new Set(), budget);
    waiting = "";
    if (out.length > MOST_TEXT) throw tooMuch();
  };
  const holds = (condition: string, from: string) => {
    const spelled = condition
      .replace(
        /\bdefined\s*(?:\(\s*(\w+)\s*\)|(\w+))/g,
        (_, inside?: string, bare?: string) =>
          macros.has(inside ?? bare ?? "") ? "1" : "0",
      )
      .replace(
        /\b__has_include\s*\(\s*(?:"([^"]+)"|<([^>]+)>)\s*\)/g,
        (_, near?: string, far?: string) =>
          find?.(near ?? far ?? "", from, Boolean(near)) ? "1" : "0",
      );
    const value = calculate(
      expand(spelled, macros, new Set(), budget),
      (_, args) => (args ? undefined : 0),
    );
    if (value === undefined) open.push(`#if ${condition.trim()}`);
    return Boolean(value);
  };

  const include = (text: string, from: string) => {
    const spelled = /^["<]/.test(text)
      ? text
      : expand(text, macros, new Set(), budget).trim();
    const [, near, far] = /^(?:"([^"]+)"|<([^>]+)>)/.exec(spelled) ?? [];
    const name = near ?? far;
    if (!name) return;
    const file = find?.(name, from, Boolean(near));
    if (!file) {
      if (near) elsewhere.push(near);
      return;
    }
    if (once.has(file.path)) return;
    files += 1;
    if (files > MOST_FILES) throw tooMuch();
    run(file.text, file.path);
  };

  const run = (text: string, from: string) => {
    for (const line of tidy(text).split("\n")) {
      const directive = /^\s*#\s*(\w+)\b\s*(.*)$/.exec(line);
      const isOn = nest.every((part) => part.isOn);
      const top = nest[nest.length - 1];
      // `#binding-cells = <2>;` starts with a # as well, and is none.
      switch (directive && !/^\s*#[\w-]+\s*=/.test(line) ? directive[1] : "") {
        case "ifdef":
        case "ifndef":
        case "if": {
          const [, kind, rest] = directive!;
          const isTrue =
            isOn &&
            (kind === "if"
              ? holds(rest, from)
              : macros.has(rest.trim().split(/\s/)[0]) === (kind === "ifdef"));
          // Inside a part that does not count, nothing does.
          nest.push({ isOn: isTrue, isDone: isTrue || !isOn });
          break;
        }
        case "elif":
        case "elifdef":
        case "elifndef":
          if (top) {
            const [, kind, rest] = directive!;
            top.isOn =
              !top.isDone &&
              (kind === "elif"
                ? holds(rest, from)
                : macros.has(rest.trim().split(/\s/)[0]) ===
                  (kind === "elifdef"));
            top.isDone ||= top.isOn;
          }
          break;
        case "else":
          if (top) {
            top.isOn = !top.isDone;
            top.isDone = true;
          }
          break;
        case "endif":
          nest.pop();
          break;
        case "define":
          if (isOn) {
            flush();
            define(directive![2], macros);
          }
          break;
        case "undef":
          if (isOn) {
            flush();
            macros.delete(directive![2].trim());
          }
          break;
        case "include":
          if (isOn) {
            flush();
            include(directive![2], from);
          }
          break;
        case "pragma":
          if (isOn && directive![2].trim() === "once") once.add(from);
          break;
        case "error":
        case "warning":
          break;
        default:
          if (isOn) waiting += `${line}\n`;
      }
    }
  };
  if (before) run(before, "");
  run(source, path);
  flush();
  return { text: out, macros, elsewhere, open };
}

const tooMuch = () =>
  new UnreadableKeymap("The macros in this file go too deep for Studio.");

function define(text: string, macros: Map<string, Macro>) {
  // Only a bracket right behind the name makes it a macro with parameters.
  const found = /^(\w+)(?:\(([^)]*)\))?\s*(.*)$/.exec(text);
  if (!found) return;
  const params = found[2]?.split(",").map((name) => name.trim());
  const isVariadic = params?.[params.length - 1]?.endsWith("...") ?? false;
  if (params && isVariadic) {
    const last = params[params.length - 1].replace(/\.\.\.$/, "");
    params[params.length - 1] = last || "__VA_ARGS__";
  }
  macros.set(found[1], {
    params: params?.length === 1 && params[0] === "" ? [] : params,
    isVariadic,
    body: found[3].trim(),
  });
}

function expand(
  text: string,
  macros: Macros,
  hidden: ReadonlySet<string>,
  budget: { steps: number; most: number },
): string {
  let out = "";
  let at = 0;
  /**
   * What a macro became. When that ends in the name of one with brackets, and they
   * come right behind it, both belong together.
   */
  const add = (piece: string) => {
    const last = /([A-Za-z_]\w*)\s*$/.exec(piece);
    if (
      last &&
      !hidden.has(last[1]) &&
      macros.get(last[1])?.params &&
      /^\s*\(/.test(text.slice(at, at + 200))
    ) {
      out += piece.slice(0, last.index);
      text = last[1] + text.slice(at);
      at = 0;
      return;
    }
    out += piece;
  };
  while (at < text.length) {
    if (text[at] === '"') {
      const end = endOfString(text, at);
      out += text.slice(at, end);
      at = end;
      continue;
    }
    if (/\d/.test(text[at])) {
      const number = /[\w.]+/y;
      number.lastIndex = at;
      const [word] = number.exec(text)!;
      out += word;
      at += word.length;
      continue;
    }
    NAME.lastIndex = at;
    const name = NAME.exec(text)?.[0];
    if (!name) {
      out += text[at];
      at += 1;
      continue;
    }
    at += name.length;
    const macro = hidden.has(name) ? undefined : macros.get(name);
    if (!macro) {
      out += name;
      continue;
    }
    budget.steps += 1;
    if (budget.steps > budget.most) throw tooMuch();
    const inside = new Set([...hidden, name]);
    if (!macro.params) {
      add(expand(macro.body, macros, inside, budget));
      continue;
    }
    const start = /^\s*\(/.exec(text.slice(at, at + 200));
    const call = start && readCall(text, at + start[0].length);
    if (!call) {
      out += name;
      continue;
    }
    at = call.end;
    const filled = fill(macro, call.args, (argument) =>
      expand(argument, macros, hidden, budget),
    );
    if (filled.length + out.length > MOST_TEXT) throw tooMuch();
    add(expand(filled, macros, inside, budget));
  }
  return out;
}

function fill(
  { params = [], isVariadic, body }: Macro,
  args: string[],
  open: (argument: string) => string,
): string {
  const values = new Map<string, string>();
  params.forEach((name, index) => {
    const isLast = isVariadic && index === params.length - 1;
    values.set(
      name,
      (isLast ? args.slice(index).join(",") : args[index] ?? "").trim(),
    );
  });
  return body
    .replace(
      /"(?:[^"\\]|\\.)*"|(##\s*)?(#?)\b([A-Za-z_]\w*)\b(?=(\s*##)?)/g,
      (
        found,
        glued: string | undefined,
        quoted: string,
        name: string | undefined,
        gluing: string | undefined,
      ) => {
        const value = name === undefined ? undefined : values.get(name);
        if (value === undefined) return found;
        if (glued) return `##${value}`;
        if (quoted) return `"${value.replace(/["\\]/g, "\\$&")}"`;
        return gluing ? value : open(value);
      },
    )
    .replace(/\s*##\s*/g, "");
}

function endOfString(text: string, start: number): number {
  let at = start + 1;
  while (at < text.length && text[at] !== '"') at += text[at] === "\\" ? 2 : 1;
  return at + 1;
}

/** What stands in the brackets, up to the closing one. */
function readCall(
  text: string,
  start: number,
): { args: string[]; end: number } | undefined {
  const args = [""];
  let depth = 0;
  for (let at = start; at < text.length; at += 1) {
    const letter = text[at];
    if (letter === '"') {
      const end = endOfString(text, at);
      args[args.length - 1] += text.slice(at, end);
      at = end - 1;
      continue;
    }
    if (letter === ")" && depth === 0) return { args, end: at + 1 };
    if (letter === "," && depth === 0) {
      args.push("");
      continue;
    }
    if (letter === "(") depth += 1;
    if (letter === ")") depth -= 1;
    args[args.length - 1] += letter;
  }
  return undefined;
}

// ---- Numbers ------------------------------------------------------------------------

/** How tightly each operator binds, the loosest first. */
const OPERATORS: readonly (readonly string[])[] = [
  ["||"],
  ["&&"],
  ["|"],
  ["^"],
  ["&"],
  ["==", "!="],
  ["<=", ">=", "<", ">"],
  ["<<", ">>"],
  ["+", "-"],
  ["*", "/", "%"],
];

/** Works out a constant. Undefined when a name in it means nothing here. */
export function calculate(
  text: string,
  valueOf: (name: string, args?: string[]) => number | undefined,
): number | undefined {
  let at = 0;
  const skip = () => {
    while (/\s/.test(text[at] ?? "")) at += 1;
  };
  const operator = (level: number) => {
    skip();
    // `<` must not take half of `<<`, nor `|` half of `||`.
    const found = OPERATORS.flat()
      .filter((sign) => text.startsWith(sign, at))
      .sort((left, right) => right.length - left.length)[0];
    if (!found || !OPERATORS[level].includes(found)) return undefined;
    at += found.length;
    return found;
  };
  const binary = (level: number): number => {
    if (level === OPERATORS.length) return unary();
    let left = binary(level + 1);
    for (let sign = operator(level); sign; sign = operator(level)) {
      left = apply(sign, left, binary(level + 1));
    }
    return left;
  };
  const unary = (): number => {
    skip();
    const letter = text[at];
    if (letter === "-" || letter === "!" || letter === "~" || letter === "+") {
      at += 1;
      const value = unary();
      if (letter === "+") return value;
      if (letter === "-") return -value;
      return letter === "~" ? ~value : Number(!value);
    }
    if (letter === "(") {
      at += 1;
      const value = binary(0);
      skip();
      if (text[at] !== ")") return NaN;
      at += 1;
      return value;
    }
    const number = /^(0[xX][\da-fA-F]+|\d+)[uUlL]*/.exec(text.slice(at));
    if (number) {
      at += number[0].length;
      const [, digits] = number;
      return /^0\d/.test(digits) ? Number.parseInt(digits, 8) : Number(digits);
    }
    NAME.lastIndex = at;
    const name = NAME.exec(text)?.[0];
    if (!name) return NaN;
    at += name.length;
    const call = text[at] === "(" ? readCall(text, at + 1) : undefined;
    if (call) at = call.end;
    return valueOf(name, call?.args) ?? NaN;
  };

  if (!text.trim()) return undefined;
  const value = binary(0);
  skip();
  return at < text.length || Number.isNaN(value) ? undefined : value;
}

function apply(sign: string, left: number, right: number): number {
  if (Number.isNaN(left) || Number.isNaN(right)) return NaN;
  switch (sign) {
    case "||":
      return Number(Boolean(left || right));
    case "&&":
      return Number(Boolean(left && right));
    case "|":
      return (left | right) >>> 0;
    case "^":
      return (left ^ right) >>> 0;
    case "&":
      return (left & right) >>> 0;
    case "==":
      return Number(left === right);
    case "!=":
      return Number(left !== right);
    case "<=":
      return Number(left <= right);
    case ">=":
      return Number(left >= right);
    case "<":
      return Number(left < right);
    case ">":
      return Number(left > right);
    case "<<":
      return (left << right) >>> 0;
    case ">>":
      return left >>> right;
    case "+":
      return left + right;
    case "-":
      return left - right;
    case "*":
      return left * right;
    case "/":
      return Math.trunc(left / right);
    default:
      return left % right;
  }
}

// ---- Devicetree ------------------------------------------------------------------------

export interface Node {
  name: string;
  labels: string[];
  /** As written, without the semicolon. */
  props: Map<string, string>;
  children: Node[];
}

/** The file as a tree. Calls of macros it does not have are left out. */
export function parseTree(text: string): Node {
  const root: Node = { name: "", labels: [], props: new Map(), children: [] };
  let at = 0;

  /** The place of the next of these letters that is not inside anything. */
  const seek = (letters: string): number => {
    let depth = 0;
    for (let index = at; index < text.length; index += 1) {
      const letter = text[index];
      if (letter === '"') index = endOfString(text, index) - 1;
      else if (depth === 0 && letters.includes(letter)) return index;
      else if (letter === "(") depth += 1;
      else if (letter === ")") depth -= 1;
    }
    return -1;
  };
  const body = (node: Node, isRoot: boolean) => {
    for (;;) {
      while (/[\s;]/.test(text[at] ?? "")) at += 1;
      if (at >= text.length) {
        if (isRoot) return;
        throw new UnreadableKeymap(
          "This file ends too early. A bracket is not closed.",
        );
      }
      if (text[at] === "}") {
        at += 1;
        if (isRoot) continue;
        return;
      }
      const end = seek("{};=(");
      if (end < 0) {
        at = text.length;
        continue;
      }
      const head = text.slice(at, end).trim();
      at = end + 1;
      if (text[end] === "}") {
        // The last thing in a node had no semicolon.
        if (isRoot) continue;
        return;
      }
      if (text[end] === "(") {
        const call = readCall(text, at);
        at = call?.end ?? text.length;
      } else if (text[end] === "{") {
        const parts = head
          .replace(/\/[\w-]+\/(?=\s)/g, "")
          .split(":")
          .map((part) => part.trim());
        const child: Node = {
          name: parts.pop() ?? "",
          labels: parts,
          props: new Map(),
          children: [],
        };
        node.children.push(child);
        body(child, false);
      } else if (text[end] === "=") {
        const stop = seek(";}");
        node.props.set(
          head,
          text.slice(at, stop < 0 ? undefined : stop).trim(),
        );
        at = stop < 0 ? text.length : stop;
      } else if (head) {
        node.props.set(head, "");
      }
    }
  };
  body(root, true);
  return root;
}

export function everyNode(node: Node): Node[] {
  return [node, ...node.children.flatMap(everyNode)];
}

export const textOf = (node: Node, prop: string): string | undefined =>
  /"((?:[^"\\]|\\.)*)"/.exec(node.props.get(prop) ?? "")?.[1];

/** The cells of `<&kp A>, <&mt LSHFT B>`, each behavior with its values. */
export function bindingsOf(value: string): string[][] {
  const out: string[][] = [];
  const text = value.replace(/^\s*<|>\s*$|>\s*,\s*</g, " ");
  let at = 0;
  while (at < text.length) {
    if (/\s/.test(text[at])) {
      at += 1;
      continue;
    }
    const start = at;
    let depth = 0;
    while (at < text.length && (depth > 0 || !/[\s&]/.test(text[at]))) {
      if (text[at] === "(") depth += 1;
      if (text[at] === ")") depth -= 1;
      at += 1;
    }
    if (at === start) {
      // A reference: the sign and the name behind it.
      at += 1;
      while (at < text.length && /[\w-]/.test(text[at])) at += 1;
      out.push([text.slice(start + 1, at)]);
      continue;
    }
    out[out.length - 1]?.push(text.slice(start, at));
  }
  return out;
}
