// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Button } from "../view/kit";
import type { HoldTap } from "./model";
import { decide, THIS, type KeyEvent, type Rules } from "./timing";

/**
 * What the settings do, as situations everybody knows. Time runs from left to
 * right, the line is the time a hold needs. This key is a filled bar, another
 * one an outlined bar. It is pale for as long as the keyboard waits, and from
 * the moment it is sure it is a hold (solid) or a tap (a dot).
 *
 * The answers come from the same rules as in the firmware (`timing.ts`), so
 * they change with every setting, and with your own fingers.
 */

interface Scene {
  id: string;
  title: string;
  events: KeyEvent[];
  /** What a person wants to happen here. */
  hopes?: "hold" | "tap";
}

const press = (key: string, from: number, to: number): KeyEvent[] => [
  { key, isDown: true, at: from },
  { key, isDown: false, at: to },
];
const scene = (
  id: string,
  title: string,
  hopes: Scene["hopes"],
  ...keys: KeyEvent[][]
): Scene => ({
  id,
  title,
  hopes,
  events: keys.flat().sort((left, right) => left.at - right.at),
});

const OTHER = "other";
/** A key that must not turn it into a hold. */
const NEAR = "near";

function scenesFor({
  others,
  idleMs,
  quickTapMs,
  retroTap,
  termMs,
}: HoldTap): Scene[] {
  const isPicky = others.kind !== "any";
  const list = [
    scene(
      "chord",
      others.kind === "other-hand"
        ? "Hold it, tap a key of the other hand"
        : "Hold it, tap another key",
      "hold",
      press(THIS, 0, 250),
      press(OTHER, 80, 165),
    ),
    scene(
      "typing",
      "Type two letters fast",
      "tap",
      press(THIS, 0, 105),
      press(OTHER, 65, 160),
    ),
  ];
  if (isPicky) {
    list.push(
      scene(
        "near",
        others.kind === "other-hand"
          ? "Hold it, tap a key of the same hand"
          : "Hold it, tap a key that does not count",
        "tap",
        press(THIS, 0, 250),
        press(NEAR, 80, 165),
      ),
    );
  }
  if (idleMs !== undefined) {
    list.push(
      scene(
        "idle",
        "Hold it right after typing",
        undefined,
        press("before", -100, -50),
        press(THIS, 0, 250),
        press(OTHER, 80, 165),
      ),
    );
  }
  if (quickTapMs !== undefined) {
    list.push(
      scene(
        "quick",
        "Tap it, then hold it to repeat",
        "tap",
        press(THIS, -110, -55),
        press(THIS, 0, termMs + 90),
      ),
    );
  }
  list.push(
    scene(
      "alone",
      retroTap ? "Hold it alone, then let go" : "Hold it alone",
      retroTap ? "tap" : undefined,
      press(THIS, 0, termMs + 90),
    ),
  );
  return list;
}

const rulesFor = (recipe: HoldTap): Rules => ({
  flavor: recipe.flavor,
  termMs: recipe.termMs,
  quickTapMs: recipe.quickTapMs,
  idleMs: recipe.idleMs,
  counts: recipe.others.kind === "any" ? undefined : (key) => key !== NEAR,
  onRelease: recipe.onRelease,
  retroTap: recipe.retroTap,
});

export function HoldPicture({
  recipe,
  onTerm,
}: {
  recipe: HoldTap;
  onTerm: (termMs: number) => void;
}) {
  const scenes = scenesFor(recipe);
  const rules = rulesFor(recipe);
  const { termMs } = recipe;
  const from =
    recipe.idleMs !== undefined || recipe.quickTapMs !== undefined ? -125 : -12;
  const [reach, setReach] = useState<number>();
  // While the line is dragged the scale has to stand still.
  const to = reach ?? Math.max(300, termMs + 110);
  const box = useRef<HTMLDivElement>(null);

  const drag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const area = box.current?.getBoundingClientRect();
    if (!area || event.button !== 0) return;
    const { currentTarget: handle, pointerId } = event;
    handle.setPointerCapture(pointerId);
    setReach(to);
    const move = (next: PointerEvent) => {
      const at = (next.clientX - area.left) / area.width;
      const ms = from + at * (to - from);
      onTerm(Math.round(Math.max(60, Math.min(to - 12, ms)) / 5) * 5);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      setReach(undefined);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };

  return (
    <div
      ref={box}
      className="w-time"
      data-dragging={reach === undefined ? undefined : ""}
      style={
        {
          "--from": from,
          "--span": to - from,
          "--term": termMs,
        } as CSSProperties
      }
    >
      <button
        type="button"
        className="w-term"
        role="slider"
        aria-label="How long a hold takes"
        aria-valuemin={60}
        aria-valuemax={600}
        aria-valuenow={termMs}
        aria-valuetext={`${termMs} milliseconds`}
        title="Drag it. A shorter time makes holds come sooner."
        onPointerDown={drag}
        onKeyDown={(event) => {
          const step = {
            ArrowRight: 5,
            ArrowUp: 5,
            ArrowLeft: -5,
            ArrowDown: -5,
            PageUp: 50,
            PageDown: -50,
          }[event.key];
          if (!step) return;
          event.preventDefault();
          onTerm(Math.max(60, Math.min(600, termMs + step)));
        }}
      >
        <span>{termMs} ms</span>
      </button>
      <ol>
        {scenes.map(({ id, title, events, hopes }) => (
          <Lane
            key={id}
            title={title}
            events={events}
            rules={rules}
            hopes={hopes}
          />
        ))}
        <Live recipe={recipe} rules={rules} />
      </ol>
    </div>
  );
}

/** The bars of a key, also of one that is still down. */
function barsOf(events: readonly KeyEvent[], now: number) {
  const bars: { key: string; from: number; to: number }[] = [];
  const down = new Map<string, number>();
  for (const { key, isDown, at } of events) {
    if (isDown) down.set(key, at);
    else {
      const from = down.get(key);
      if (from !== undefined) bars.push({ key, from, to: at });
      down.delete(key);
    }
  }
  down.forEach((from, key) => bars.push({ key, from, to: now }));
  return bars;
}

function Lane({
  title,
  events,
  rules,
  hopes,
  now = Infinity,
  isLive,
}: {
  title: string;
  events: readonly KeyEvent[];
  rules: Rules;
  hopes?: Scene["hopes"];
  now?: number;
  isLive?: boolean;
}) {
  const verdicts = decide(events, rules, now);
  const verdict = verdicts[verdicts.length - 1];
  const bars = barsOf(events, now);
  const mine = bars.filter(({ key }) => key === THIS);
  const waiting = mine.length > 0 && verdicts.length < mine.length;
  const isWrong = Boolean(verdict && hopes && verdict.result !== hopes);
  const answer = waiting || !verdict ? "" : verdict.result;
  return (
    <li data-live={isLive ? "" : undefined}>
      <span>{title}</span>
      <b data-wrong={isWrong ? "" : undefined}>
        {answer === "hold" ? "Hold" : answer === "tap" ? "Tap" : ""}
        {isWrong && (
          <span className="hidden">, which is not what you want</span>
        )}
      </b>
      <div aria-hidden="true">
        {mine.map(({ from, to }, index) => {
          const own = verdicts[index];
          return (
            <i key={`this ${index}`} className="w-this" style={span(from, to)}>
              {own?.result === "hold" && <i style={part(from, to, own.at)} />}
              {own?.result === "tap" && (
                <i data-tap="" style={part(from, to, Math.min(own.at, to))} />
              )}
            </i>
          );
        })}
        {bars
          .filter(({ key }) => key !== THIS)
          .map(({ key, from, to }, index) => (
            <i
              key={`${key} ${index}`}
              className="w-other"
              style={span(from, to)}
            />
          ))}
      </div>
    </li>
  );
}

const span = (from: number, to: number) =>
  ({ "--a": from, "--b": to }) as CSSProperties;
const part = (from: number, to: number, at: number) =>
  ({ "--in": to > from ? (at - from) / (to - from) : 0 }) as CSSProperties;

/** Left hand, where most keyboards have it. Good enough to try it out. */
const LEFT =
  /^(Key[QWERTASDFGZXCVB]|Digit[1-5]|Tab|CapsLock|ShiftLeft|ControlLeft|AltLeft|MetaLeft|Backquote|IntlBackslash|Escape)$/;

/** The same with your own fingers. The first key you press is the one with the hold. */
function Live({ recipe, rules }: { recipe: HoldTap; rules: Rules }) {
  const [isOn, setOn] = useState(false);
  const [events, setEvents] = useState<KeyEvent[]>([]);
  const [now, setNow] = useState(Infinity);
  const isPicky = recipe.others.kind === "other-hand";

  useEffect(() => {
    if (!isOn) return;
    let start = 0;
    let first = "";
    let frame = 0;
    let list: KeyEvent[] = [];
    const down = new Set<string>();
    const nameOf = (code: string) =>
      code === first
        ? THIS
        : isPicky && LEFT.test(code) === LEFT.test(first)
          ? `${NEAR}`
          : code;
    const tick = () => {
      setNow(performance.now() - start);
      frame = requestAnimationFrame(tick);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      const isDown = event.type === "keydown";
      if (isDown && event.code === "Escape") {
        setOn(false);
        return;
      }
      if (isDown && down.size === 0) {
        start = event.timeStamp;
        first = event.code;
        list = [];
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(tick);
      }
      if (!isDown && !down.has(event.code)) return;
      if (isDown) down.add(event.code);
      else down.delete(event.code);
      list = [
        ...list,
        { key: nameOf(event.code), isDown, at: event.timeStamp - start },
      ];
      setEvents(list);
      if (down.size > 0) setNow(event.timeStamp - start);
      else {
        cancelAnimationFrame(frame);
        setNow(Infinity);
      }
    };
    const stop = () => setOn(false);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    window.addEventListener("blur", stop);
    window.addEventListener("pointerdown", stop, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      window.removeEventListener("blur", stop);
      window.removeEventListener("pointerdown", stop, true);
    };
  }, [isOn, isPicky]);

  return (
    <>
      {(isOn || events.length > 0) && (
        <Lane
          title={
            events.length > 0
              ? "You"
              : "Hold a key, and tap another one meanwhile"
          }
          events={events}
          rules={rules}
          now={now}
          isLive
        />
      )}
      <li className="w-try">
        <Button
          kind="tinted"
          data-live={isOn ? "" : undefined}
          aria-pressed={isOn}
          onClick={() => {
            setEvents([]);
            setNow(Infinity);
            setOn(true);
          }}
        >
          {isOn ? "Listening, Esc ends it" : "Try it with your fingers"}
        </Button>
      </li>
    </>
  );
}
