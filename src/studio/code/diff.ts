// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

export interface Row {
  kind: "same" | "add" | "del";
  text: string;
  /** Where it stands in the new file, from 0. A line that is gone has none. */
  line?: number;
}

/** Rows are padded into columns. A wider column is not a change. */
const words = (line: string) => line.trim().replace(/\s+/g, " ");

/** What has to go and what has to come, line by line. */
export function diffLines(before: string, after: string): Row[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const x = a.map(words);
  const y = b.map(words);
  let start = 0;
  while (start < a.length && start < b.length && x[start] === y[start])
    start += 1;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    x[a.length - 1 - end] === y[b.length - 1 - end]
  )
    end += 1;
  const left = a.slice(start, a.length - end);
  const right = b.slice(start, b.length - end);

  // The longest part that stays, for what lies between.
  const width = right.length + 1;
  const best = new Uint16Array((left.length + 1) * width);
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      best[i * width + j] =
        words(left[i]) === words(right[j])
          ? best[(i + 1) * width + j + 1] + 1
          : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
    }
  }
  const rows: Row[] = b
    .slice(0, start)
    .map((text, line) => ({ kind: "same", text, line }));
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    if (
      i < left.length &&
      j < right.length &&
      words(left[i]) === words(right[j])
    ) {
      rows.push({ kind: "same", text: right[j], line: start + j });
      i += 1;
      j += 1;
    } else if (
      i < left.length &&
      (j >= right.length ||
        best[(i + 1) * width + j] >= best[i * width + j + 1])
    ) {
      rows.push({ kind: "del", text: left[i] });
      i += 1;
    } else {
      rows.push({ kind: "add", text: right[j], line: start + j });
      j += 1;
    }
  }
  for (let index = b.length - end; index < b.length; index += 1) {
    rows.push({ kind: "same", text: b[index], line: index });
  }
  return rows;
}

export type ShortRow = Row | { kind: "gap"; text: string; line?: undefined };

/** Only what changed, with a few lines around it. */
export function shorten(rows: readonly Row[], near = 3): ShortRow[] {
  const keep = new Set<number>();
  rows.forEach(({ kind }, index) => {
    if (kind === "same") return;
    for (let at = index - near; at <= index + near; at += 1) keep.add(at);
  });
  const out: ShortRow[] = [];
  rows.forEach((row, index) => {
    if (keep.has(index)) out.push(row);
    else if (out.length > 0 && out[out.length - 1].kind !== "gap") {
      out.push({ kind: "gap", text: "" });
    }
  });
  if (out[out.length - 1]?.kind === "gap") out.pop();
  return out;
}
