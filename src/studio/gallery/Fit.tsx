// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useLayoutEffect, useRef } from "react";

/** The largest title in Studio. A short name does not get larger than this. */
const MOST = 168;
const LEAST = 34;
/** As in the style of the titles. */
const TIGHT = -0.04;

let pen: CanvasRenderingContext2D | null | undefined;
/** How wide a word is, for each pixel of its size. */
function widthOf(word: string): number {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return word.length * 0.6;
  pen.font = "500 100px Onest, system-ui, sans-serif";
  return pen.measureText(word).width / 100 + TIGHT * [...word].length;
}

/** A name as large as the line allows. Names have no spaces to break at. */
export function Fit({ children }: { children: string }) {
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const element = title.current;
    if (!element) return undefined;
    const fit = () => {
      const size = Math.floor(element.clientWidth / widthOf(children));
      element.style.fontSize = `${Math.max(LEAST, Math.min(MOST, size))}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    // The first time the font may still be on its way. `fonts.ready` does not know yet.
    document.fonts.addEventListener("loadingdone", fit);
    return () => {
      document.fonts.removeEventListener("loadingdone", fit);
      observer.disconnect();
    };
  }, [children]);
  return (
    <h1 ref={title}>
      <span>{children}</span>
    </h1>
  );
}
