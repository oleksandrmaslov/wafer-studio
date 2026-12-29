// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useLayoutEffect, useRef } from "react";
import { film, type Words } from "./engine";

/**
 * Makes its parent wear the accent. The parent needs `position: relative` and
 * its own corners. What is written in the parent stays on black, the film finds
 * it by itself. Behind it lies the same film, drawn once, for browsers that
 * cannot draw the living one.
 */
export function Film({
  edge,
  die,
  free,
  words,
}: {
  /** Only the rim. */
  edge?: boolean;
  /** Turns over, and runs through its colours. */
  die?: boolean;
  /** Nothing is written on it. */
  free?: boolean;
  /** Where the words are, when they are not in the parent. */
  words?: () => Element | null | undefined;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const where = useRef(words);
  where.current = words;
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    return film.wear(element, {
      isFree: free,
      isRim: edge,
      isDie: die,
      words: () => findWords(element, where.current?.()),
    });
  }, [die, edge, free]);
  return (
    <span className="film" data-edge={edge ? "" : undefined} aria-hidden="true">
      <canvas ref={canvas} width={8} height={8} />
    </span>
  );
}

function findWords(
  canvas: HTMLCanvasElement,
  from: Element | null | undefined,
): Words | undefined {
  const parent = canvas.parentElement?.parentElement;
  if (!parent) return undefined;
  const host = from ?? parent.closest("[data-key]") ?? parent;

  // A key can be turned. Its legend stands in the middle, that is enough.
  const face = host.querySelector<HTMLElement>(".face:not([data-old])");
  if (face) {
    // The lines of it, not the box they may fill.
    const lines = [...face.children].map((line) =>
      line instanceof HTMLElement ? line.offsetWidth : face.offsetWidth,
    );
    return { x: 0, y: 0, w: Math.max(...lines) / 2, h: face.offsetHeight / 2 };
  }
  const box = canvas.getBoundingClientRect();
  const range = document.createRange();
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const child of host.childNodes) {
    if (child instanceof Element && child.matches(".film, .hidden")) continue;
    let rect: DOMRect;
    if (child instanceof SVGElement) rect = child.getBoundingClientRect();
    else {
      range.selectNodeContents(child);
      rect = range.getBoundingClientRect();
    }
    if (rect.width === 0 || rect.height === 0) continue;
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.right);
    bottom = Math.max(bottom, rect.bottom);
  }
  if (left > right) return undefined;
  return {
    x: (left + right) / 2 - (box.left + box.width / 2),
    y: (top + bottom) / 2 - (box.top + box.height / 2),
    w: (right - left) / 2,
    h: (bottom - top) / 2,
  };
}
