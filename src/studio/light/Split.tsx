// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, type ReactNode } from "react";
import { drawSplit, type SplitState } from "./split";
import "./split.css";

/** A piece of the film with two sides and the light between them. */
export function Split({
  left,
  right,
  isBusy,
}: {
  left: ReactNode;
  right: ReactNode;
  isBusy?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const second = useRef<HTMLDivElement>(null);
  const state = useRef<SplitState>({ sides: [] });
  state.current.isBusy = isBusy;

  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    state.current.sides = [first.current, second.current];
    return drawSplit(element, state.current);
  }, []);

  return (
    <div className="split">
      <canvas ref={canvas} aria-hidden="true" />
      <div ref={first} className="split-side">
        {left}
      </div>
      <div ref={second} className="split-side">
        {right}
      </div>
    </div>
  );
}
