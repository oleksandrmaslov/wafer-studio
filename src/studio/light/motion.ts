// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * Movement, from the motion system of the WAFER dongle.
 *
 * Three of its rules carry over, the rest belongs to a display you look at and
 * not to a tool you work with:
 *   1. Everything comes from somewhere: a change starts where you caused it and
 *      reaches the keys later, the further away they are.
 *   2. Light brings the news: it arrives first, then the key changes.
 *   3. Things have mass: springs, no curves.
 */

/** The same springs as on the dongle. k is stiffness, z damping. */
export const SPRING = {
  key: { k: 1100, z: 0.6 },
  die: { k: 420, z: 0.62 },
  sheet: { k: 260, z: 0.86 },
} as const;
export type SpringName = keyof typeof SPRING;

/** Px per millisecond. How fast light runs over the keys. */
const SPEED = 2.6;

export const isStill = () =>
  typeof window === "undefined" ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Calls back when the page turns light or dark. */
export function onTheme(changed: () => void): () => void {
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  const root = new MutationObserver(changed);
  scheme.addEventListener("change", changed);
  root.observe(document.documentElement, { attributes: true });
  return () => {
    scheme.removeEventListener("change", changed);
    root.disconnect();
  };
}

/** A spring as a CSS easing, so that the browser can run it on its own. */
function solve({ k, z }: { k: number; z: number }) {
  const damping = 2 * z * Math.sqrt(k);
  const dt = 1 / 960;
  const path = [0];
  let x = 0;
  let v = 0;
  for (let step = 1; step < 1200; step += 1) {
    v += (k * (1 - x) - damping * v) * dt;
    x += v * dt;
    path.push(x);
    if (Math.abs(1 - x) < 0.002 && Math.abs(v) < 0.04) break;
  }
  const count = 28;
  const length = path.length * dt * 1000;
  const points = Array.from({ length: count + 1 }, (_, index) => {
    const at = Math.round((index / count) * (path.length - 1));
    return index === count ? 1 : Number(path[at].toFixed(4));
  });
  return {
    easing: `linear(${points.join(", ")})`,
    duration: Math.round(length),
    points,
  };
}

const SOLVED = {
  key: solve(SPRING.key),
  die: solve(SPRING.die),
  sheet: solve(SPRING.sheet),
};
const each = <T>(pick: (name: SpringName) => T) => ({
  key: pick("key"),
  die: pick("die"),
  sheet: pick("sheet"),
});

/** For `element.animate`. */
export const EASE = each((name) => ({
  easing: SOLVED[name].easing,
  duration: SOLVED[name].duration,
}));
/** How long each of them takes. */
export const SPRING_MS = each((name) => SOLVED[name].duration);

/** The same spring for what is drawn, on the same path as in the style sheet. */
export function springAt(name: SpringName, ms: number): number {
  const { duration, points } = SOLVED[name];
  const at = Math.min(1, Math.max(0, ms / duration)) * (points.length - 1);
  const step = Math.min(points.length - 2, Math.floor(at));
  return points[step] + (points[step + 1] - points[step]) * (at - step);
}

/** `--spring-key`, `--spring-key-ms` and so on, for the style sheets. */
export function installSprings(root: HTMLElement = document.documentElement) {
  for (const [name, { easing, duration }] of Object.entries(EASE)) {
    root.style.setProperty(`--spring-${name}`, easing);
    root.style.setProperty(`--spring-${name}-ms`, `${duration}ms`);
  }
}

// ---- Where the last thing you did came from ---------------------------------

export interface Point {
  x: number;
  y: number;
}

let origin: Point | undefined;

export function originOf(): Point {
  return origin ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

/** Something else than the pointer caused it, for example a key you pressed. */
export function comeFrom(from: Point | Element | null | undefined) {
  if (!from) return;
  if (from instanceof Element) {
    const box = from.getBoundingClientRect();
    origin = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  } else {
    origin = from;
  }
}

export function trackOrigin(): () => void {
  const down = (event: PointerEvent) => {
    origin = { x: event.clientX, y: event.clientY };
  };
  const key = () => comeFrom(document.activeElement?.closest("button, input"));
  window.addEventListener("pointerdown", down, true);
  window.addEventListener("keydown", key, true);
  return () => {
    window.removeEventListener("pointerdown", down, true);
    window.removeEventListener("keydown", key, true);
  };
}

/** How long light needs from there to here. */
export function delayFrom(from: Point, to: Point, longest = 420): number {
  return Math.min(longest, Math.hypot(to.x - from.x, to.y - from.y) / SPEED);
}
