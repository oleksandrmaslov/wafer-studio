// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { layoutOf } from "../../boards";
import { viewsOf, type Layout, type Opened } from "../../layouts";
import { boardShape } from "../geometry";
import { film } from "../light/engine";
import { drawSplit, type SplitState } from "../light/split";
import type { KeyView } from "../model/view";
import { DrawnBoard, type Ink } from "../view/DrawnBoard";
import { fitShape } from "../view/shape";
import { FILM } from "./inks";

/**
 * A piece of the film, as on the start screen. It is dark where something is written.
 * Keys are black, so the film around them can stay bright.
 */
export function Block({
  top,
  middle,
  bottom,
  isOpen,
}: {
  top: ReactNode;
  middle?: ReactNode;
  bottom?: ReactNode;
  isOpen?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const last = useRef<HTMLDivElement>(null);
  const state = useRef<SplitState>({ sides: [], isWhole: true });
  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    state.current.sides = [first.current, last.current];
    return drawSplit(element, state.current);
  }, []);
  // Also when nothing else moves.
  useEffect(() => film.wake(), [bottom, top]);
  return (
    <div className="g-block split" data-open={isOpen ? "" : undefined}>
      <canvas ref={canvas} aria-hidden="true" />
      <div ref={first} className="g-title">
        {top}
      </div>
      {middle}
      <div ref={last} className="g-rest">
        {bottom}
      </div>
    </div>
  );
}

export function Picture({
  opened,
  index,
  ink,
  onPoint,
}: {
  opened: Opened;
  index: number;
  ink: Ink;
  onPoint?: (position: number | undefined) => void;
}) {
  const shape = useMemo(
    () => fitShape(boardShape(opened.physical)),
    [opened.physical],
  );
  const keys = useMemo(() => viewsOf(opened, index), [index, opened]);
  const { height, width, x, y } = shape.bounds;
  return (
    <svg
      className="g-board"
      viewBox={`${x} ${y} ${width} ${height}`}
      role="img"
      aria-label={`${opened.keymap.layers[index].name}: ${keys
        .map(({ view }) => view.main)
        .filter(Boolean)
        .join(" ")}`}
    >
      <DrawnBoard
        shape={shape}
        keys={keys}
        ink={ink}
        isSmall
        onPoint={onPoint}
      />
    </svg>
  );
}

const BLANK: KeyView = { kind: "press", main: "", char: false, title: "" };
/** The same keyboard before it is known what is on it. */
export function Empty({ layout }: { layout: Layout }) {
  const { board, shape = 0 } = layout;
  const drawn = useMemo(
    () => board && fitShape(boardShape(layoutOf(board, shape))),
    [board, shape],
  );
  if (!drawn) return null;
  const { height, width, x, y } = drawn.bounds;
  return (
    <svg
      className="g-board"
      viewBox={`${x} ${y} ${width} ${height}`}
      aria-hidden="true"
    >
      <DrawnBoard
        shape={drawn}
        keys={drawn.keys.map(() => ({ view: BLANK }))}
        ink={FILM}
        isSmall
      />
    </svg>
  );
}
