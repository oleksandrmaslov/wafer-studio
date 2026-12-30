// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useLayoutEffect, useRef, type Ref } from "react";
import { Film } from "../light/Film";
import { EASE, isStill } from "../light/motion";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The piece under whatever is chosen in a group. There is one per group and it
 * travels, so you see where the choice went. It has mass: it stretches along
 * its way and gets thinner across it, and it lands on a spring.
 *
 * Put it first inside a positioned container. It looks for the chosen child.
 */
export function Pill({
  chosen,
  now,
  accent,
  as: Tag = "span",
}: {
  /** Selector of the chosen child. */
  chosen: string;
  /** Changes whenever the choice or the layout may have changed. */
  now: unknown;
  /** Wears the film. Otherwise it is a plain raised piece. */
  accent?: boolean;
  /** A list may only have items in it. */
  as?: "span" | "li";
}) {
  const pill = useRef<HTMLElement>(null);
  const last = useRef<Box>();

  useLayoutEffect(() => {
    const element = pill.current;
    // Not a ref from outside: on the first run that one is not set yet.
    const container = element?.parentElement;
    if (!element || !container) return;
    const place = (travel: boolean) => {
      const target = container.querySelector<HTMLElement>(chosen);
      element.hidden = !target;
      if (!target) {
        last.current = undefined;
        return;
      }
      const inner = target.getBoundingClientRect();
      const outer = container.getBoundingClientRect();
      const box: Box = {
        x:
          inner.left - outer.left - container.clientLeft + container.scrollLeft,
        y: inner.top - outer.top - container.clientTop + container.scrollTop,
        w: inner.width,
        h: inner.height,
      };
      const before = last.current;
      last.current = box;
      Object.assign(element.style, {
        width: `${box.w}px`,
        height: `${box.h}px`,
        translate: `${box.x}px ${box.y}px`,
        borderRadius: getComputedStyle(target).borderRadius,
      });
      if (!before || !travel || isStill()) return;
      const dx = box.x - before.x;
      const dy = box.y - before.y;
      if (Math.hypot(dx, dy) < 1 && Math.abs(box.w - before.w) < 1) return;
      const far = Math.min(1, Math.hypot(dx, dy) / 320);
      const along = Math.abs(dx) >= Math.abs(dy);
      element.getAnimations().forEach((animation) => animation.cancel());
      element.animate(
        [
          {
            width: `${before.w}px`,
            height: `${before.h}px`,
            translate: `${before.x}px ${before.y}px`,
          },
          {},
        ],
        EASE.die,
      );
      element.animate(
        [
          { scale: "1 1" },
          {
            scale: along
              ? `${1 + 0.14 * far} ${1 - 0.2 * far}`
              : `${1 - 0.16 * far} ${1 + 0.16 * far}`,
            offset: 0.35,
          },
          { scale: "1 1" },
        ],
        { duration: EASE.die.duration * 0.8, easing: "ease-in-out" },
      );
    };
    place(true);
    const observer = new ResizeObserver(() => place(false));
    observer.observe(container);
    return () => observer.disconnect();
  }, [chosen, now]);

  return (
    <Tag
      ref={pill as Ref<never>}
      className="pill"
      data-accent={accent ? "" : undefined}
      aria-hidden="true"
    >
      {accent && (
        <Film
          words={() =>
            pill.current?.parentElement?.querySelector<HTMLElement>(chosen)
          }
        />
      )}
    </Tag>
  );
}
