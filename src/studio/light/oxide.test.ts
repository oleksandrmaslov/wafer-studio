// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { oxideRows } from "./oxide";

const rows = oxideRows();
const STEPS = rows.length / 8;
const colour = (line: number, step: number) => {
  const at = (line * STEPS + step) * 4;
  return [...rows.slice(at, at + 3)];
};
const light = (value: number) => {
  const part = value / 255;
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
};

it("white is readable on every colour of the deep row", () => {
  for (let step = 0; step < STEPS; step++) {
    const [r, g, b] = colour(1, step).map(light);
    const contrast = 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
    expect(contrast, `step ${step}`).toBeGreaterThanOrEqual(4.5);
  }
});

it("both rows end where they begin, so there is no seam", () => {
  for (const line of [0, 1]) {
    const [first, last] = [colour(line, 0), colour(line, STEPS - 1)];
    first.forEach((part, index) =>
      expect(Math.abs(part - last[index])).toBeLessThanOrEqual(2),
    );
  }
});

it("the board inside a chat has the same colours", () => {
  const board = readFileSync("assistants/server/board.html", "utf8");
  const source = readFileSync("src/studio/light/oxide.ts", "utf8");
  const colours = [...source.matchAll(/\[[\d.]+, "#(\w{6})"\]/g)];
  expect(colours).toHaveLength(30);
  for (const [, hex] of colours) expect(board).toContain(hex);
});
