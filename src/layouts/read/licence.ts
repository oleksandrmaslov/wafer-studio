// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/** Licences under which Studio may keep a copy, with the name of the author. */
const FREE = [
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "CC0-1.0",
  "Unlicense",
];

/** A sentence of each, which no other licence has. */
const SIGNS: readonly (readonly [string, string])[] = [
  ["Permission is hereby granted, free of charge", "MIT"],
  ["Apache License", "Apache-2.0"],
  ["released into the public domain", "Unlicense"],
  ["CC0", "CC0-1.0"],
];

export const isLicenceFile = (path: string) =>
  /^(un)?licen[cs]e|^copying/i.test(path) && !path.includes("/");

export interface Licence {
  /** As in the SPDX list. */
  name: string;
  /** Who it names. */
  whose: string;
}

/**
 * The licence of a repository, or of one file when only that says something. Without one
 * all rights are the author's: MIT, the licence of ZMK, does not pass itself on.
 */
export function readLicence(
  text: string | undefined,
  source: string,
): Licence | undefined {
  const head = source.slice(0, 3000);
  const whoseOf = (from: string) =>
    /Copyright\s*(?:\(c\)|©)?\s*((?:\d{4}|\[|<|,|-|\s)*[^\n*]*)/
      .exec(from)?.[1]
      .replace(/^[\s*/]+|[\s*/]+$/g, "")
      .slice(0, 80) ?? "";
  if (text?.trim()) {
    const name = SIGNS.find(([sign]) => text.includes(sign))?.[1];
    return name ? { name, whose: whoseOf(text) } : undefined;
  }
  const line = /SPDX-License-Identifier:\s*([\w.+-]+)/.exec(head)?.[1];
  return line && FREE.includes(line)
    ? { name: line, whose: whoseOf(head) }
    : undefined;
}
