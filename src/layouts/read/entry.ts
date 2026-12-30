// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Layout } from "../entry";

const isText = (value: unknown, form = /^[^\n]{0,80}$/): value is string =>
  typeof value === "string" && form.test(value);
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;
const isList = (value: unknown, most: number, form?: RegExp) =>
  Array.isArray(value) &&
  value.length <= most &&
  value.every((one) => isText(one, form));

const PATH = /^(\/\/)?(?!.*(^|\/)\.\.(\/|$))[^\\\n<>"]{1,240}$/;
const KEYS = new Set(
  (
    "repo file at title board shape keys letters has combos stars layers parts " +
    "defines"
  ).split(" "),
);

/** Whether this is what the form in Studio writes, and nothing else. */
export function isEntry(value: unknown): value is Layout {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    Object.keys(entry).every((key) => KEYS.has(key)) &&
    isText(entry.repo, /^[\w-]+\/[\w.-]+$/) &&
    isText(entry.file, PATH) &&
    String(entry.file).endsWith(".keymap") &&
    isText(entry.at, /^[0-9a-f]{40}$/) &&
    (entry.title === undefined || isText(entry.title, /^\S[^\n<>]{0,23}$/)) &&
    (entry.board === undefined ||
      (isText(entry.board) && isNumber(entry.shape))) &&
    isNumber(entry.keys) &&
    isText(entry.letters) &&
    isList(entry.has, 4) &&
    isNumber(entry.combos) &&
    isNumber(entry.stars) &&
    isList(entry.layers, 40) &&
    isList(entry.parts, 200, PATH) &&
    (entry.defines === undefined || isList(entry.defines, 10, /^\w+$/))
  );
}
