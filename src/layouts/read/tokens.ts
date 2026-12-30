// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { usageFromName } from "../../studio/model/keymapFile";
import {
  bindingsOf,
  calculate,
  everyNode,
  type Macros,
  type Node,
} from "../../studio/model/keymapSource";
import usages from "./usages.json";

/*
 * What a key does, in a word: `04` is A, `mt:700e1:70004` a Shift that is A when it is
 * tapped, `-` and `.` let through or do nothing, `?name` is something of their own.
 * The own behaviors of a file are followed to what they do, as far as ZMK can do it
 * without them.
 */

const AS_IS = new Set(
  (
    "kp kt trans none mt lt gresc sk sl mo tog to sys_reset bootloader bt ext_power " +
    "out caps_word key_repeat studio_unlock rgb_ug bl soft_off mkp mmv msc"
  ).split(" "),
);
/** As they were called before. */
const OLD: Readonly<Record<string, string>> = { reset: "sys_reset", cp: "kp" };

/** The behaviors a file makes itself: what kind it is, and what it uses. */
export type Made = ReadonlyMap<string, { kind: string; uses: string[][] }>;

export function readMade(root: Node): Made {
  const made = new Map<string, { kind: string; uses: string[][] }>();
  for (const { labels, name, props } of everyNode(root)) {
    const kind = props.get("compatible") ?? "";
    if (!kind.includes("zmk,behavior")) continue;
    const entry = { kind, uses: bindingsOf(props.get("bindings") ?? "") };
    for (const label of labels.length > 0 ? labels : [name]) {
      made.set(label, entry);
    }
  }
  return made;
}

/** Files for other languages are written with the names of the USB standard. */
const USAGES = new Map(
  usages.keys.split("|").flatMap((line) => {
    const [code, ...names] = line.split(" ");
    return names.map((name) => [name, Number.parseInt(code, 16)] as const);
  }),
);
const usageOf = (name: string) =>
  name.startsWith("HID_USAGE_KEY_")
    ? USAGES.get(name.slice("HID_USAGE_KEY_".length))
    : undefined;

const hex = (value: number) => (value >>> 0).toString(16);

export function tokenReader(
  made: Made,
  macros: Macros,
): (binding: readonly string[]) => string {
  const numberOf = (raw: string | undefined): number | undefined => {
    if (!raw) return undefined;
    const text = raw.replace(/\bHID_USAGE_KEY_\w+/g, (name) =>
      String(usageOf(name) ?? name),
    );
    // The names of keys, with all their brackets.
    const key = /[A-Za-z_]/.test(text) ? usageFromName(text) : undefined;
    return (
      key ??
      calculate(text, (name) => {
        const body = macros.get(name)?.body;
        return body ? calculate(body, () => undefined) : undefined;
      })
    );
  };

  /** What it is when it is tapped, and what when it is held: at most two. */
  const meaning = ([name, ...args]: readonly string[], depth = 0): string[] => {
    const ref = OLD[name] ?? name;
    if (AS_IS.has(ref)) {
      const values = args.map(numberOf);
      if (values.includes(undefined)) return [`?${ref}`];
      return [[ref, ...values.map((value) => hex(value!))].join(":")];
    }
    const own = made.get(ref);
    const first = own?.uses[0];
    if (!own || !first || depth > 5) return [`?${ref}`];
    if (own.kind.includes("hold-tap") && own.uses.length === 2) {
      const [hold] = meaning([first[0], ...args.slice(0, 1)], depth + 1);
      const [tap] = meaning([own.uses[1][0], ...args.slice(1, 2)], depth + 1);
      return [tap, hold];
    }
    if (own.kind.includes("sticky")) {
      const value = numberOf(args[0]);
      const as = first[0] === "mo" ? "sl" : "sk";
      return [value === undefined ? `?${ref}` : `${as}:${hex(value)}`];
    }
    if (/tap-dance|morph/.test(own.kind)) {
      const rest = first.slice(1);
      return meaning([first[0], ...(rest.length ? rest : args)], depth + 1);
    }
    return [`?${ref}`];
  };

  return (binding) => {
    const [tap, hold] = meaning(binding);
    if (hold !== undefined && tap.startsWith("kp:")) {
      const usage = tap.slice(3);
      if (/^kp:700e[0-7]$/.test(hold)) return `mt:${hold.slice(3)}:${usage}`;
      if (hold.startsWith("mo:")) return `lt:${hold.slice(3)}:${usage}`;
    }
    if (tap === "trans") return "-";
    if (tap === "none") return ".";
    // Plain keys are most of it, so they are written short.
    return /^kp:700([0-9a-f]{2})$/.exec(tap)?.[1] ?? tap;
  };
}

/** A key for a layer that is not there does nothing, whatever the file says. */
export function real(token: string, count: number): string {
  const [ref, layer = "", usage = ""] = token.split(":");
  if (!["mo", "lt", "to", "tog", "sl"].includes(ref)) return token;
  if (Number.parseInt(layer, 16) < count) return token;
  if (ref !== "lt") return ".";
  return /^700([0-9a-f]{2})$/.exec(usage)?.[1] ?? `kp:${usage}`;
}
