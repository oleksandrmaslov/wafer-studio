// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Flavor } from "./model";

/**
 * Hold or tap? The same decision as in ZMK's `behavior_hold_tap.c`, so that the
 * picture in the panel is not a guess. It gives the same answers as ZMK's own
 * tests, see `proto/workshop`.
 */

/** The key the hold-tap is on. Everything else is another key. */
export const THIS = "this";

export interface KeyEvent {
  key: string;
  isDown: boolean;
  /** Milliseconds. */
  at: number;
}

export interface Rules {
  flavor: Flavor;
  termMs: number;
  quickTapMs?: number;
  idleMs?: number;
  /** Which other keys may turn it into a hold. Without it, all of them. */
  counts?: (key: string) => boolean;
  onRelease?: boolean;
  retroTap?: boolean;
}

export type Why =
  | "key-up"
  | "other-key-down"
  | "other-key-up"
  | "timer"
  | "quick-tap"
  | "retro-tap";

export interface Verdict {
  /** When the key was pressed, and when it was clear what it is. */
  from: number;
  at: number;
  result: "hold" | "tap";
  why: Why;
}

type Moment = Exclude<Why, "retro-tap">;

/** What each flavor makes of a moment. Not listed means it goes on waiting. */
const ANSWERS: Readonly<
  Record<Flavor, Partial<Record<Moment, "hold" | "tap">>>
> = {
  "hold-preferred": { "other-key-down": "hold", timer: "hold" },
  balanced: { "other-key-up": "hold", timer: "hold" },
  "tap-preferred": { timer: "hold" },
  "tap-unless-interrupted": { "other-key-down": "hold", timer: "tap" },
};

/** One answer for each press of the key, up to `now`. */
export function decide(
  events: readonly KeyEvent[],
  rules: Rules,
  now = Infinity,
): Verdict[] {
  const { flavor, termMs, quickTapMs = -1, idleMs = -1 } = rules;
  const verdicts: Verdict[] = [];
  let last = { key: "", at: -Infinity };
  let open: { from: number; first?: string; down: Set<string> } | undefined;
  /** Decided by time, but with retro tap it can still become a tap. */
  let late: Verdict | undefined;

  const settle = (moment: Moment, at: number) => {
    if (!open) return;
    let result =
      moment === "key-up" || moment === "quick-tap"
        ? ("tap" as const)
        : ANSWERS[flavor][moment];
    if (!result) return;
    if (rules.counts && open.first !== undefined && !rules.counts(open.first)) {
      result = "tap";
    }
    const verdict: Verdict = { from: open.from, at, result, why: moment };
    if (result === "tap") last = { key: THIS, at: open.from };
    if (result === "hold" && moment === "timer" && rules.retroTap) {
      late = verdict;
    }
    verdicts.push(verdict);
    open = undefined;
  };

  for (const { key, isDown, at } of events) {
    if (at > now) break;
    if (open && at > open.from + termMs) settle("timer", open.from + termMs);

    if (key === THIS) {
      if (isDown) {
        open = { from: at, down: new Set() };
        const isQuick =
          last.at + idleMs > at ||
          (last.key === THIS && last.at + quickTapMs > at);
        if (isQuick) settle("quick-tap", at);
      } else if (open) settle("key-up", at);
      else if (late) {
        Object.assign(late, { at, result: "tap", why: "retro-tap" });
        last = { key: THIS, at: late.from };
        late = undefined;
      }
      continue;
    }

    if (late) {
      late.at = at;
      late = undefined;
    }
    if (open) {
      if (isDown !== Boolean(rules.onRelease)) open.first ??= key;
      if (isDown) {
        open.down.add(key);
        settle("other-key-down", at);
      } else if (open.down.has(key)) settle("other-key-up", at);
    }
    if (isDown && at > last.at) last = { key, at };
  }
  if (open && now >= open.from + termMs) {
    settle("timer", open.from + termMs);
  }
  return verdicts;
}
