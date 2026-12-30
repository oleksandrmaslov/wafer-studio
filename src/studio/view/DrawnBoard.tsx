// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { SheetLayer } from "../desk";
import type { BoardShape } from "../geometry";
import { WayMark } from "../workshop/gestures";

export const FONT = "Onest, system-ui, sans-serif";

export interface Ink {
  key: string;
  edge: string;
  /** A key without anything of its own. */
  hole: string;
  legend: string;
  /** What shines through from the layer below. */
  faint: string;
  /** The second word. */
  ash: string;
}

/** Lines of a word that has to fit into a key, longest part first. */
function fit(
  text: string,
  max: number,
  room = 84,
): { lines: string[]; size: number } {
  const parts = text.split(/\s+/);
  const lines =
    parts.length > 1 && text.length > 7
      ? [
          parts.slice(0, Math.ceil(parts.length / 2)).join(" "),
          parts.slice(Math.ceil(parts.length / 2)).join(" "),
        ]
      : [text];
  const longest = Math.max(...lines.map((line) => [...line].length), 1);
  return { lines, size: Math.max(9, Math.min(max, room / (longest * 0.57))) };
}

type Entry = SheetLayer["keys"][number];

/** One key, from its upper left corner. */
export function DrawnKey({
  w,
  h,
  entry,
  ink,
  isSmall,
  corners,
}: {
  w: number;
  h: number;
  entry: Entry;
  ink: Ink;
  isSmall?: boolean;
  /** The same key on more layers. */
  corners?: (Entry | undefined)[];
}) {
  const through = entry.view.kind === "through";
  const view = through ? entry.below ?? entry.view : entry.view;
  const empty = through || view.kind === "none";
  // Paper has room for a word, and nobody to ask what a picture means.
  const way = isSmall && !view.sub ? view.way : undefined;
  const second = way ? undefined : view.sub ?? view.how;
  const main = view.char
    ? {
        lines: [view.main],
        size: corners ? 27 : (second ? 28 : 32) + (isSmall ? 6 : 0),
      }
    : fit(view.main, corners ? 16 : isSmall ? 24 : 19, isSmall ? 92 : 84);
  const middle = h / 2 - ((second || way) && !corners ? 9 : 0);
  return (
    <>
      <rect
        x="3"
        y="3"
        width={w - 6}
        height={h - 6}
        rx="13"
        fill={empty ? ink.hole : ink.key}
        stroke={empty ? "none" : ink.edge}
        strokeWidth="1.6"
      />
      <g fill={through ? ink.faint : ink.legend}>
        {main.lines.map((line, index) => (
          <text
            key={index}
            x={w / 2}
            y={
              middle + main.size * (0.35 + index - (main.lines.length - 1) / 2)
            }
            fontSize={main.size}
          >
            {line}
          </text>
        ))}
      </g>
      {second && (
        <text
          x={w / 2}
          y={h - 15}
          fontSize={isSmall ? fit(second, 19).size : 13}
          fill={ink.ash}
        >
          {second}
        </text>
      )}
      {way && (
        <WayMark
          way={way}
          x={w / 2 - 20}
          y={h - 30}
          width={40}
          height={16}
          color={ink.ash}
        />
      )}
      {corners?.map((other, index) => {
        const small = other?.view;
        if (!small || ["through", "none"].includes(small.kind)) return null;
        const right = index % 2 === 1;
        const { lines, size } = fit(small.main, small.char ? 17 : 12);
        return (
          <text
            key={index}
            x={right ? w - 10 : 10}
            y={index < 2 ? 21 : h - 11}
            textAnchor={right ? "end" : "start"}
            fontSize={
              small.char ? 17 : Math.max(9.5, Math.min(size * 0.75, 12.5))
            }
            fill={ink.ash}
          >
            {lines[0]}
          </text>
        );
      })}
    </>
  );
}

/** A layer as a drawing: on paper, and wherever many of them stand together. */
export function DrawnBoard({
  shape,
  keys,
  ink,
  corners,
  isSmall,
  onPoint,
}: {
  shape: BoardShape;
  keys: SheetLayer["keys"];
  ink: Ink;
  /** Up to four more layers, printed small in the corners. */
  corners?: SheetLayer[];
  /** On a screen, many to a page. The words are larger, and a picture is enough. */
  isSmall?: boolean;
  onPoint?: (position: number | undefined) => void;
}) {
  return (
    <g fontFamily={FONT} fontWeight="500" textAnchor="middle">
      {shape.keys.map((key, position) => {
        const entry = keys[position];
        if (!entry) return null;
        return (
          <g
            key={position}
            onPointerEnter={onPoint && (() => onPoint(position))}
            onPointerLeave={onPoint && (() => onPoint(undefined))}
            transform={`translate(${key.x} ${key.y})${key.r ? ` rotate(${key.r} ${key.ox} ${key.oy})` : ""}`}
          >
            <DrawnKey
              w={key.w}
              h={key.h}
              entry={entry}
              ink={ink}
              isSmall={isSmall}
              corners={corners?.map(({ keys: other }) => other[position])}
            />
          </g>
        );
      })}
    </g>
  );
}
