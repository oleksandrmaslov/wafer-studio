// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { BOARDS, drawBoard } from "../../boards";
import { BoardPicture } from "../../boards/BoardPicture";
import type { Point } from "../light/motion";
import { KeyLight } from "../light/keys";

const DRAWN = BOARDS.map(({ keys }) => drawBoard(keys));
/** Where the keys of each board start among all keys of the wall. */
const FIRST = DRAWN.map((_, index) =>
  DRAWN.slice(0, index).reduce((sum, { keys }) => sum + keys.length, 0),
);
/** Px per millisecond, and never longer than this. */
const SPEED = 1.1;
const LONGEST = 240;

/**
 * Keyboards to look around in. All of them have the same scale, so a large one is
 * large. Point at one and its keys light up one after the other, from where you
 * came in. Every key has its own light, so it can turn around halfway.
 */
export function Wall({
  opening,
  isDisabled,
  onOpen,
}: {
  /** The one that is on its way. */
  opening?: string;
  isDisabled: boolean;
  onOpen: (boardId: string) => void;
}) {
  const wall = useRef<HTMLUListElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const light = useRef<KeyLight>();

  useLayoutEffect(() => {
    const [list, element] = [wall.current, canvas.current];
    if (!list || !element) return;
    const made = new KeyLight(element);
    light.current = made;
    const place = () => {
      const all = list.getBoundingClientRect();
      const pictures = [...list.querySelectorAll(".wall-picture")].map(
        (picture) => picture.getBoundingClientRect(),
      );
      made.place(
        DRAWN.flatMap(({ box, keys }, index) => {
          const at = pictures[index];
          const scale = at.width / box.width;
          return keys.map(({ corner, h, r, w, x, y }) => ({
            x: at.left - all.left + (x - box.x) * scale,
            y: at.top - all.top + (y - box.y) * scale,
            // It covers the white one below, up to its soft edge.
            w: w * scale + 0.7,
            h: h * scale + 0.7,
            angle: (r * Math.PI) / 180,
            radius: corner * scale + 0.3,
            edge: 2,
          }));
        }),
        all.width,
        all.height,
      );
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(list);
    return () => {
      observer.disconnect();
      made.close();
      light.current = undefined;
    };
  }, []);

  /** From a place in the picture, or from its middle. */
  const shine = (index: number, isOn: boolean, from?: Point) => {
    const { box, keys } = DRAWN[index];
    const pictures = wall.current?.querySelectorAll(".wall-picture");
    const picture = pictures?.[index]?.getBoundingClientRect();
    if (!picture) return;
    const scale = picture.width / box.width;
    const [x, y] = from
      ? [from.x - picture.left, from.y - picture.top]
      : [picture.width / 2, picture.height / 2];
    keys.forEach((key, position) => {
      const far = Math.hypot(
        (key.x - box.x) * scale - x,
        (key.y - box.y) * scale - y,
      );
      light.current?.look(FIRST[index] + position, {
        wears: isOn ? "all" : "nothing",
        delay: Math.min(LONGEST, far / SPEED) * (isOn ? 1 : 0.5),
        ease: isOn ? 70 : 110,
      });
    });
  };
  const pointed = (event: PointerEvent) => ({
    x: event.clientX,
    y: event.clientY,
  });

  return (
    <ul className="wall" ref={wall}>
      {BOARDS.map(({ id, keys, name }, index) => {
        const { box } = DRAWN[index];
        return (
          <li key={id}>
            <button
              type="button"
              className="wall-board"
              disabled={isDisabled}
              onClick={() => onOpen(id)}
              onPointerEnter={(event) => shine(index, true, pointed(event))}
              onPointerLeave={(event) => {
                if (opening !== id) shine(index, false, pointed(event));
              }}
              onFocus={(event) => {
                // A click brings the focus as well, and the light is there then.
                if (event.currentTarget.matches(":focus-visible")) {
                  shine(index, true);
                }
              }}
              onBlur={(event) => {
                if (!event.currentTarget.matches(":hover")) shine(index, false);
              }}
              style={
                {
                  "--w": box.width / 100,
                  "--h": box.height / 100,
                } as CSSProperties
              }
            >
              <span className="wall-picture">
                <BoardPicture keys={keys} />
              </span>
              <strong>{name}</strong>
              <small>{keys.length} keys</small>
            </button>
          </li>
        );
      })}
      <canvas ref={canvas} aria-hidden="true" />
    </ul>
  );
}
