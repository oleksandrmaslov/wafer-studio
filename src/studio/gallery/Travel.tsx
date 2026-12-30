// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useMemo } from "react";
import type { BoardKey } from "../desk";
import type { BoardShape, KeyShape } from "../geometry";
import { DrawnKey, FONT, type Ink } from "../view/DrawnBoard";

/*
 * A layer that moves from one keyboard to another. Every key is there once and goes to
 * its new place, so you see where it went. One that has no place stays behind and is
 * gone, one that becomes a part of another key goes into it.
 */
export interface Traveller {
  id: string;
  /** What it is on their keyboard, and where. */
  there?: { key: number; entry: BoardKey };
  /** The same here. Without a key it only goes there and is not seen any more. */
  here?: { key: number; entry?: BoardKey };
  /** It is not on this keyboard at all. */
  isLost?: boolean;
}

const WIDTH = 1000;
const MOST_HEIGHT = 470;

/** The keyboard in the middle of the picture, as large as it fits. */
function fit({ bounds }: BoardShape, height: number) {
  const scale = Math.min(
    WIDTH / bounds.width,
    MOST_HEIGHT / bounds.height,
    1.5,
  );
  const dx = WIDTH / 2 - (bounds.x + bounds.width / 2) * scale;
  const dy = height / 2 - (bounds.y + bounds.height / 2) * scale;
  return ({ cx, cy, r }: KeyShape) =>
    `translate(${(cx * scale + dx).toFixed(1)}px, ${(cy * scale + dy).toFixed(1)}px) rotate(${r}deg) scale(${scale.toFixed(3)})`;
}
const heightOf = ({ bounds }: BoardShape) =>
  Math.min(MOST_HEIGHT, (WIDTH / bounds.width) * bounds.height);

export function Travel({
  travellers,
  there,
  here,
  isHere,
  lit,
  label,
  ink,
}: {
  travellers: readonly Traveller[];
  there: BoardShape;
  here: BoardShape;
  /** They have arrived. */
  isHere: boolean;
  /** Keys that are shown to somebody, of the keyboard that is there to see. */
  lit?: ReadonlySet<number>;
  label: string;
  ink: Ink;
}) {
  const height = Math.max(heightOf(there), heightOf(here));
  const [placeThere, placeHere] = useMemo(
    () => [fit(there, height), fit(here, height)],
    [height, here, there],
  );
  const light: Ink = {
    ...ink,
    key: "#fff",
    hole: "#fff",
    legend: "#0b0b0d",
    faint: "#0b0b0d",
    ash: "#4a4a52",
  };
  const lost: Ink = {
    ...ink,
    key: "rgb(11 11 13 / 0.4)",
    hole: "rgb(11 11 13 / 0.4)",
    edge: "#fff",
  };
  return (
    <svg
      className="travel"
      viewBox={`-4 -4 ${WIDTH + 8} ${height + 8}`}
      role="img"
      aria-label={label}
      data-here={isHere ? "" : undefined}
      fontFamily={FONT}
      fontWeight="500"
      textAnchor="middle"
    >
      {travellers.map(({ here: to, id, isLost, there: from }, index) => {
        const now = isHere ? to : from;
        const entry = now?.entry ?? from?.entry ?? to?.entry;
        // It is drawn in the size it has where it can be seen last.
        const shape = to?.entry ? here.keys[to.key] : there.keys[from!.key];
        if (!entry || !shape) return null;
        const spot = isHere
          ? to
            ? placeHere(here.keys[to.key])
            : placeThere(there.keys[from!.key])
          : from
            ? placeThere(there.keys[from.key])
            : placeHere(here.keys[to!.key]);
        const isSeen = Boolean(isHere ? to?.entry : from);
        const isLit = Boolean(now && lit?.has(now.key));
        return (
          <g
            key={id}
            data-lost={isLost ? "" : undefined}
            style={{
              transform: isSeen ? spot : `${spot} scale(0.5)`,
              opacity: isSeen ? 1 : 0,
              transitionDelay: `${(index % 12) * 14}ms`,
            }}
          >
            <g transform={`translate(${-shape.w / 2} ${-shape.h / 2})`}>
              <DrawnKey
                w={shape.w}
                h={shape.h}
                entry={entry}
                isSmall
                ink={isLit ? light : isLost && !isHere ? lost : ink}
              />
            </g>
          </g>
        );
      })}
    </svg>
  );
}
