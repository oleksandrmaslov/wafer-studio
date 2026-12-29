// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getHidBaseUsage } from "../behaviors/actionCatalog";
import { isModifierCode, usageForCode } from "../keyboard/typeThrough";
import {
  charsForUsage,
  isModifierUsage,
  kb,
  legendForUsage,
  type Computer,
} from "./model/computer";
import { tapOf } from "./model/intent";
import { resolve, type Reading } from "./model/reach";

export interface TestState {
  layerIndex: number;
  live: ReadonlySet<number>;
  heard: ReadonlySet<number>;
  lit: ReadonlySet<number>;
  via: ReadonlySet<number>;
}

interface Spot {
  layerIndex: number;
  position: number;
}

const WORDS =
  "about after again air all also and another any are around as ask away back be because been before big both but by came can come could day did different do down each end even every eye far few find first five fly for from game get give go good great had hand hard has have he head help her here high him his home house how if in into is it jazz jump just keep kind know large last leave left life light like line little live long look made make man many may me mean men might more most move much must my name near need never new next night no not now of off old on one only open or other our out over own part people place play point quick quiet quite read right run said same saw say sea see set she should show small so some soon sound still such take tell than that the their them then there these they thing think this those thought three through time to too two under up us use very want was water way we well went were what when where which while white who why wide will with word work world would wrap write year yes you young your zero zone".split(
    " ",
  );

/**
 * What the computer hears, shown on the keyboard.
 *
 * A computer gets characters, not positions, so Studio works out which key it
 * must have been. The board turns to the layer that key is on: it follows your
 * hands. Keys the computer never hears (layers, Bluetooth) can't light up, and
 * the count does not wait for them.
 */
export function useTest({
  isOn,
  reading,
  computer,
  order,
  onLeave,
}: {
  isOn: boolean;
  reading: Reading | undefined;
  computer: Computer;
  order: number[];
  onLeave: () => void;
}) {
  const [layerIndex, setLayerIndex] = useState(0);
  const [pressed, setPressed] = useState<ReadonlyMap<string, Spot>>(new Map());
  const [heard, setHeard] = useState<ReadonlySet<number>>(new Set());
  const [tape, setTape] = useState<{ id: number; text: string }[]>([]);
  const [lesson, setLesson] = useState<{
    text: string;
    at: number;
    miss: boolean;
  }>();
  const count = useRef(0);
  const shiftAt = useRef(0);
  const escapeAt = useRef(0);

  /** Usage → where it is, nearest layer first. */
  const spots = useMemo(() => {
    const map = new Map<number, Spot[]>();
    if (!reading) return map;
    const layers = reading.intents
      .map((_, index) => index)
      .filter((index) => reading.paths[index])
      .sort(
        (left, right) =>
          (reading.paths[left]?.length ?? 0) -
          (reading.paths[right]?.length ?? 0),
      );
    for (const index of layers) {
      for (const position of order) {
        const intent = reading.intents[index]?.[position];
        const tap = intent && tapOf(intent);
        const usages = tap === undefined ? [] : [tap];
        if (intent?.kind === "hold-tap" && intent.hold.kind === "modifier") {
          usages.push(intent.hold.usage);
        }
        for (const usage of usages) {
          map.set(usage, [
            ...(map.get(usage) ?? []),
            { layerIndex: index, position },
          ]);
        }
      }
    }
    return map;
  }, [order, reading]);

  const audible = useMemo(() => {
    const positions = new Set<number>();
    spots.forEach((list) =>
      list.forEach(({ position }) => positions.add(position)),
    );
    return positions.size;
  }, [spots]);

  const layerRef = useRef(0);
  layerRef.current = layerIndex;
  const lessonRef = useRef(lesson);
  lessonRef.current = lesson;

  /** Letters first, because that is what an unknown key most likely was. */
  const whereIs = useCallback(
    (usage: number): Spot | undefined => {
      const list = spots.get(usage) ?? [];
      const shown = layerRef.current;
      if (reading) {
        const visible = list.find(({ position, layerIndex: index }) => {
          const seen = resolve(reading, shown, position);
          return seen.layerIndex === index;
        });
        if (visible) return { ...visible, layerIndex: shown };
      }
      return list[0];
    },
    [reading, spots],
  );

  useEffect(() => {
    if (!isOn) {
      setPressed(new Map());
      setLayerIndex(0);
      setLesson(undefined);
      return;
    }
    let back: number | undefined;

    const down = (event: KeyboardEvent) => {
      // Leave the browser its own shortcuts.
      if ((event.metaKey || event.ctrlKey) && !isModifierCode(event.code))
        return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea")) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      window.clearTimeout(back);

      if (event.code === "Escape") {
        if (event.timeStamp - escapeAt.current < 600) {
          onLeave();
          return;
        }
        escapeAt.current = event.timeStamp;
      }
      if (event.code.startsWith("Shift")) shiftAt.current = event.timeStamp;

      const base = usageForCode(event.code);
      if (base === undefined) return;
      // A key like "!" sends Shift and 1 in the same moment. A finger is slower.
      const together = event.shiftKey && event.timeStamp - shiftAt.current < 14;
      const chord = base + 0x02000000;
      const spot =
        (together && whereIs(chord)) || whereIs(base) || whereIs(chord);

      const legend = legendForUsage(base, computer);
      const text =
        [...event.key].length === 1 && event.key !== " "
          ? event.key
          : legend.name;
      count.current += 1;
      const id = count.current;
      setTape((before) => [...before, { id, text }].slice(-24));

      if (spot) {
        setLayerIndex(spot.layerIndex);
        setPressed((before) => new Map(before).set(event.code, spot));
        setHeard((before) => new Set(before).add(spot.position));
      }

      const current = lessonRef.current;
      if (current && !isModifierUsage(base)) {
        const wanted = current.text[current.at];
        if (event.key === wanted) {
          const at = current.at + 1;
          setLesson(
            at >= current.text.length
              ? undefined
              : { ...current, at, miss: false },
          );
          if (at >= current.text.length) {
            window.setTimeout(() => nextLesson.current?.(), 420);
          }
        } else if (event.key.length === 1 || event.key === "Enter") {
          setLesson({ ...current, miss: true });
        }
      }
    };
    const release = (code: string) => {
      setPressed((before) => {
        const after = new Map(before);
        after.delete(code);
        if (after.size === 0) {
          window.clearTimeout(back);
          back = window.setTimeout(() => setLayerIndex(0), 700);
        }
        return after;
      });
    };
    const up = (event: KeyboardEvent) => release(event.code);
    const blur = () => setPressed(new Map());

    window.addEventListener("keydown", down, { capture: true });
    window.addEventListener("keyup", up, { capture: true });
    window.addEventListener("blur", blur);
    return () => {
      window.clearTimeout(back);
      window.removeEventListener("keydown", down, { capture: true });
      window.removeEventListener("keyup", up, { capture: true });
      window.removeEventListener("blur", blur);
    };
  }, [computer, isOn, onLeave, whereIs]);

  /** Every character this keyboard can type, and where. */
  const typable = useMemo(() => {
    const map = new Map<string, Spot & { shift: boolean }>();
    const put = (char: string, spot: Spot, shift: boolean) => {
      if (!map.has(char)) map.set(char, { ...spot, shift });
    };
    spots.forEach((list, usage) => {
      if (isModifierUsage(usage)) return;
      for (const { char, with: extra } of charsForUsage(usage, computer)) {
        if (extra !== "altgr") put(char, list[0], extra === "shift");
      }
      if (getHidBaseUsage(usage) === kb(0x2c)) put(" ", list[0], false);
    });
    return map;
  }, [computer, spots]);

  const nextLesson = useRef<(chars?: string[]) => void>();
  const focus = useRef<string[]>([]);
  nextLesson.current = (chars) => {
    if (chars) focus.current = chars;
    const wanted = focus.current.filter((char) => typable.has(char));
    const possible = WORDS.filter((word) =>
      [...word].every((char) => typable.has(char)),
    );
    const letters = wanted.filter((char) => /\p{Ll}/u.test(char));
    const signs = wanted.filter((char) => !/\p{L}/u.test(char) && char !== " ");
    const pick = <T>(list: T[]) =>
      list[Math.floor(Math.random() * list.length)];
    const fitting = possible.filter((word) =>
      letters.some((char) => word.includes(char)),
    );
    const words: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      if (signs.length > 0 && (letters.length === 0 || index % 2 === 1)) {
        words.push(`${pick(signs)}${pick(signs)}${pick(signs)}`);
      } else if (fitting.length > 3) words.push(pick(fitting));
      else if (possible.length > 3 && letters.length === 0)
        words.push(pick(possible));
      else {
        const all = [...typable.keys()].filter((char) => /\p{Ll}/u.test(char));
        words.push(
          Array.from({ length: 4 }, () =>
            pick(letters.length ? letters : all),
          ).join(""),
        );
      }
    }
    setLesson({
      text: words.join(typable.has(" ") ? " " : ""),
      at: 0,
      miss: false,
    });
  };

  const goal = lesson ? typable.get(lesson.text[lesson.at]) : undefined;
  const via = useMemo(() => {
    const keys = new Set<number>();
    if (!goal || !reading) return keys;
    for (const step of reading.paths[goal.layerIndex] ?? [])
      keys.add(step.position);
    if (goal.shift) {
      const shift = spots.get(kb(0xe1))?.[0] ?? spots.get(kb(0xe5))?.[0];
      if (shift) keys.add(shift.position);
    }
    return keys;
  }, [goal, reading, spots]);

  const live = useMemo(
    () => new Set([...pressed.values()].map(({ position }) => position)),
    [pressed],
  );
  const lit = useMemo(() => new Set(goal ? [goal.position] : []), [goal]);

  return {
    state: {
      layerIndex:
        pressed.size > 0 ? layerIndex : goal?.layerIndex ?? layerIndex,
      live,
      heard: lesson ? new Set<number>() : heard,
      lit,
      via,
    } satisfies TestState,
    heard: heard.size,
    audible,
    tape,
    lesson,
    start: (chars: string[]) => nextLesson.current?.(chars),
    stop: () => setLesson(undefined),
    clear: () => {
      setHeard(new Set());
      setTape([]);
    },
  };
}

export type TestDesk = ReturnType<typeof useTest>;
