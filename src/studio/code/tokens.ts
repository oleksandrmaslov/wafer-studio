// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

export type Tone = "note" | "text" | "call" | "name" | "number" | "head";
export interface Piece {
  text: string;
  tone?: Tone;
}

const PATTERN =
  /(\/\*.*?(?:\*\/|$)|\/\/.*$|^\s\*.*$)|("(?:[^"\\]|\\.)*")|(^\s*#\s*(?:include|define|undef|if\w*|else|elif|endif)\b.*$|^CONFIG_\w+)|(&[A-Za-z_]\w*)|([A-Za-z_#][\w,-]*(?=\s*(?:=|:|\{)))|\b(0x[\da-fA-F]+|\d+)\b/g;
const TONES: Tone[] = ["note", "text", "head", "call", "name", "number"];

/** One line of a .keymap or .conf in its parts, for the eye. */
export function piecesOf(line: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const found of line.matchAll(PATTERN)) {
    if (found.index > at) out.push({ text: line.slice(at, found.index) });
    const which = found.slice(1).findIndex((part) => part !== undefined);
    out.push({ text: found[0], tone: TONES[which] });
    at = found.index + found[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at) });
  return out;
}
