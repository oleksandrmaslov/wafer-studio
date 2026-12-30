// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { EASE, isStill, originOf, type Point } from "../light/motion";

/*
 * Something large over the editor. It opens out of what was pressed and goes back into
 * it, or into the keyboard when something of it is taken there. The editor behind it
 * stays as it is and cannot be reached meanwhile.
 */
export interface OverHandle {
  /** Goes away, and says so when it is gone. */
  leave: (then: () => void, to?: Point) => void;
}

const HALF = { width: 90, height: 28 };
const AWAY = { duration: 240, easing: "cubic-bezier(0.4, 0, 0.7, 0.2)" };

/** A small piece of it around a point, as a cut through the whole. */
function around(element: HTMLElement, { x, y }: Point) {
  const box = element.getBoundingClientRect();
  const left = Math.min(box.width, Math.max(0, x - box.left));
  const top = Math.min(box.height, Math.max(0, y - box.top));
  const sides = [
    top - HALF.height,
    box.width - left - HALF.width,
    box.height - top - HALF.height,
    left - HALF.width,
  ];
  return `inset(${sides.map((side) => `${Math.max(0, side)}px`).join(" ")} round 16px)`;
}
/** Wide enough for its shadow. */
const WHOLE = "inset(-64px -64px -64px -64px round 32px)";

export const Over = forwardRef<
  OverHandle,
  { label: string; onClose: () => void; children: ReactNode }
>(function Over({ children, label, onClose }, handle) {
  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const veil = useRef<HTMLDivElement>(null);
  const from = useRef<Point>(originOf());

  useLayoutEffect(() => {
    const element = root.current;
    // What is behind it is not there for the keyboard and for screen readers.
    const others = [...(element?.parentElement?.children ?? [])].filter(
      (other): other is HTMLElement =>
        other instanceof HTMLElement &&
        other !== element &&
        !other.matches(".tip, .scroll-thumb"),
    );
    const before = document.activeElement;
    others.forEach((other) => {
      other.inert = true;
    });
    if (sheet.current && !isStill()) {
      veil.current?.animate([{ opacity: 0 }, {}], 200);
      sheet.current.animate(
        [
          { clipPath: around(sheet.current, from.current) },
          { clipPath: WHOLE },
        ],
        EASE.sheet,
      );
      sheet.current.animate([{ opacity: 0 }, {}], 120);
    }
    return () => {
      others.forEach((other) => {
        other.inert = false;
      });
      if (before instanceof HTMLElement && before.isConnected) {
        before.focus({ preventScroll: true });
      }
    };
  }, []);

  useImperativeHandle(handle, () => ({
    leave: (then, to) => {
      const element = sheet.current;
      if (!element || isStill()) {
        then();
        return;
      }
      veil.current?.animate([{}, { opacity: 0 }], {
        ...AWAY,
        fill: "forwards",
      });
      element.animate([{ opacity: 1, offset: 0.6 }, { opacity: 0 }], {
        ...AWAY,
        fill: "forwards",
      });
      const end = element.animate(
        [
          { clipPath: WHOLE },
          { clipPath: around(element, to ?? from.current) },
        ],
        { ...AWAY, fill: "forwards" },
      );
      end.finished.then(then, then);
    },
  }));

  return (
    <div ref={root} className="over">
      <div ref={veil} className="over-veil" onClick={onClose} />
      <div
        ref={sheet}
        className="over-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={label}
      >
        {children}
      </div>
    </div>
  );
});
