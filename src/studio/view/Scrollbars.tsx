// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from "react";
import { film } from "../light/engine";
import { Film } from "../light/Film";

/*
 * One bar for everything that scrolls. The page scrolls by itself as always, with the
 * wheel, a finger or the keyboard, and this shows where you are. It comes when the
 * pointer is over something longer than its place. Held, it wears the film: it is what
 * you are working on. A touch screen keeps its own bars.
 */
type Axis = "y" | "x";

const EDGE = 4;
/** The ends stay clear of round corners. */
const INSET = 8;
const LEAST = 44;
/** How long it stays after the last movement elsewhere. */
const STAYS = 900;
/** Only these are read sideways. Everything else that is wide has its own way. */
const WIDE = "pre, .code-lines";

const isLonger = (element: HTMLElement, axis: Axis) => {
  const far =
    axis === "y"
      ? element.scrollHeight - element.clientHeight
      : element.scrollWidth - element.clientWidth;
  if (far < 2 || (axis === "x" && !element.matches(WIDE))) return false;
  const style = getComputedStyle(element);
  return /auto|scroll/.test(axis === "y" ? style.overflowY : style.overflowX);
};
const isScroller = (element: HTMLElement) =>
  isLonger(element, "y") || isLonger(element, "x");

function scrollerOf(target: EventTarget | null): HTMLElement | undefined {
  let element = target instanceof Element ? target : null;
  // What is in a dialog lies above everything here and keeps the plain bar.
  if (!element?.closest(".v-lab") || element.closest("dialog"))
    return undefined;
  for (
    ;
    element && !element.matches(".v-lab");
    element = element.parentElement
  ) {
    if (element instanceof HTMLElement && isScroller(element)) return element;
  }
  return undefined;
}

/** Where the bar lies in its place, and how far one pixel of it goes. */
function measure(element: HTMLElement, axis: Axis) {
  const box = element.getBoundingClientRect();
  const isDown = axis === "y";
  const seen = isDown ? element.clientHeight : element.clientWidth;
  const all = isDown ? element.scrollHeight : element.scrollWidth;
  const at = isDown ? element.scrollTop : element.scrollLeft;
  const rail = seen - INSET * 2;
  const size = Math.max(LEAST, (rail * seen) / all);
  const ratio = (all - seen) / Math.max(1, rail - size);
  const along = (isDown ? box.top : box.left) + INSET + at / ratio;
  const across = isDown ? box.right - EDGE : box.bottom - EDGE;
  return { across, along, ratio, size };
}

export function Scrollbars() {
  const bars = useRef<Record<Axis, HTMLDivElement | null>>({
    x: null,
    y: null,
  });
  const owner = useRef<HTMLElement>();
  const hold = useRef<{ axis: Axis; from: number; start: number }>();
  const [held, setHeld] = useState<Axis>();

  useEffect(() => {
    let timer: number | undefined;
    const place = () => {
      const element = owner.current;
      for (const axis of ["y", "x"] as const) {
        const bar = bars.current[axis];
        if (!bar) continue;
        const isOn = Boolean(element?.isConnected && isLonger(element, axis));
        bar.toggleAttribute("data-on", isOn);
        if (!element || !isOn) continue;
        const { across, along, size } = measure(element, axis);
        const [length, move] =
          axis === "y"
            ? ["height", `translate(calc(${across}px - 100%), ${along}px)`]
            : ["width", `translate(${along}px, calc(${across}px - 100%))`];
        bar.style.setProperty(length, `${size}px`);
        bar.style.transform = move;
      }
    };
    const observer = new ResizeObserver(place);
    const follow = (element: HTMLElement | undefined) => {
      window.clearTimeout(timer);
      if (element === owner.current) return;
      owner.current = element;
      observer.disconnect();
      if (element) {
        observer.observe(element);
        for (const child of element.children) observer.observe(child);
      }
      place();
    };
    const over = ({ pointerType, target }: PointerEvent) => {
      if (hold.current || pointerType === "touch") return;
      if (target instanceof Element && target.closest(".scroll-thumb")) return;
      follow(scrollerOf(target));
    };
    const scrolled = ({ target }: Event) => {
      if (target === owner.current) return place();
      if (hold.current || !(target instanceof HTMLElement)) return;
      // With the keyboard, where the pointer is not.
      if (scrollerOf(target) !== target) return;
      follow(target);
      timer = window.setTimeout(() => follow(undefined), STAYS);
    };
    const leave = () => !hold.current && follow(undefined);
    document.addEventListener("pointerover", over);
    document.addEventListener("scroll", scrolled, true);
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("resize", place);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("scroll", scrolled, true);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("resize", place);
    };
  }, []);

  // The film stands still and the bar runs over it, so it has to be drawn all the time.
  useEffect(
    () =>
      held ? film.join({ pace: () => "moving", draw: () => {} }) : undefined,
    [held],
  );

  const letGo = () => {
    hold.current = undefined;
    setHeld(undefined);
  };
  return (["y", "x"] as const).map((axis) => (
    <div
      key={axis}
      ref={(element) => {
        bars.current[axis] = element;
      }}
      className="scroll-thumb"
      data-axis={axis}
      data-held={held === axis ? "" : undefined}
      aria-hidden="true"
      onPointerDown={(event) => {
        const element = owner.current;
        if (!element || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        hold.current =
          axis === "y"
            ? { axis, from: element.scrollTop, start: event.clientY }
            : { axis, from: element.scrollLeft, start: event.clientX };
        setHeld(axis);
      }}
      onPointerMove={({ clientX, clientY }) => {
        const element = owner.current;
        if (!element || !hold.current) return;
        const { from, start } = hold.current;
        const { ratio } = measure(element, axis);
        if (axis === "y") element.scrollTop = from + (clientY - start) * ratio;
        else element.scrollLeft = from + (clientX - start) * ratio;
      }}
      onPointerUp={letGo}
      onLostPointerCapture={letGo}
    >
      <i>{held === axis && <Film free />}</i>
    </div>
  ));
}
