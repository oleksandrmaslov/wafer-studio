// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import type { BoardKey, BoardProps } from "../desk";
import { film } from "../light/engine";
import { Film } from "../light/Film";
import {
  delayFrom,
  EASE,
  isStill,
  originOf,
  type Point,
} from "../light/motion";
import type { KeyView } from "../model/view";

const MAX_KEY = 88;
/** Under this a key has room for one word. */
const SMALL_KEY = 38;

/** Words get smaller, never cut. The longest part decides. */
function legendSize(view: KeyView): number {
  if (view.char) return view.sub ? 27 : 30;
  const longest = Math.max(
    1,
    ...view.main.split(/[\s/]+/).map((part) => [...part].length),
  );
  return Math.max(11, Math.min(19, 86 / (longest * 0.57)));
}

const seen = ({ view, below }: BoardKey) =>
  view.kind === "through" ? below ?? view : view;
/** Two keys that look the same are the same. */
const look = (key: BoardKey | undefined) =>
  key
    ? `${key.view.kind === "through"}|${key.view.kind === "none"}|${seen(key).main}|${seen(key).sub ?? ""}`
    : "";

function Face({ entry, old }: { entry: BoardKey; old?: boolean }) {
  const view = seen(entry);
  return (
    <span
      className="face"
      data-old={old ? "" : undefined}
      data-char={view.char ? "" : undefined}
      data-sub={view.sub ? "" : undefined}
      aria-hidden={old || undefined}
      style={
        {
          "--fs": legendSize(view),
          "--ss": (view.sub?.length ?? 0) > 8 ? 12 : 14.5,
        } as CSSProperties
      }
    >
      <span className="main">{view.main}</span>
      {view.sub && <span className="sub">{view.sub}</span>}
    </span>
  );
}

const FLASH = 620;

export interface WaveProps {
  /** Where a change of the whole board comes from. */
  source?: () => Point | undefined;
}

export function Board(props: BoardProps & WaveProps) {
  const {
    shape,
    keys,
    label,
    selected,
    changed,
    drying,
    live,
    heard,
    lit,
    via,
    searching,
    placing,
    still,
    isPreview,
    tabStop,
    source,
    onPick,
    onArea,
    onSwap,
    onEmpty,
    onHover,
  } = props;
  const { bounds } = shape;
  const board = useRef<HTMLDivElement>(null);
  const [unit, setUnit] = useState(0.6);
  const [area, setArea] = useState<DOMRect>();
  const [drag, setDrag] = useState<{
    from: number;
    x: number;
    y: number;
    over?: number;
  }>();

  useLayoutEffect(() => {
    const stage = board.current?.parentElement;
    if (!stage) return;
    const fit = () =>
      setUnit(
        Math.max(
          0.12,
          Math.min(
            stage.clientWidth / bounds.width,
            stage.clientHeight / bounds.height,
            MAX_KEY / 100,
          ),
        ),
      );
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [bounds.height, bounds.width]);

  // ---- A change runs over the keys --------------------------------------------

  const [now, setNow] = useState(keys);
  const [wave, setWave] = useState<{ was: Map<number, BoardKey>; id: number }>({
    was: new Map(),
    id: 0,
  });
  if (now !== keys) {
    setNow(keys);
    if (!still && now.length === keys.length) {
      const was = new Map<number, BoardKey>();
      keys.forEach((entry, position) => {
        if (look(entry) !== look(now[position])) {
          was.set(position, now[position]);
        }
      });
      if (was.size > 0) setWave(({ id }) => ({ was, id: id + 1 }));
    }
  }

  useLayoutEffect(() => {
    if (wave.id === 0 || wave.was.size === 0 || isStill()) return;
    const from = (wave.was.size > 2 && source?.()) || originOf();
    const longest = wave.was.size > 2 ? 420 : 170;
    const running: Animation[] = [];
    for (const position of wave.was.keys()) {
      const key = board.current?.querySelector<HTMLElement>(
        `[data-key="${position}"]`,
      );
      if (!key) continue;
      const box = key.getBoundingClientRect();
      const delay = delayFrom(
        from,
        { x: box.left + box.width / 2, y: box.top + box.height / 2 },
        longest,
      );
      const play = (
        part: string,
        frames: Keyframe[],
        options: KeyframeAnimationOptions,
      ) => {
        const element = key.querySelector(part);
        if (element) {
          running.push(
            element.animate(frames, { delay, fill: "backwards", ...options }),
          );
        }
      };
      const at = (degrees: number) => ({
        transform: `perspective(${box.height * 6}px) rotateX(${degrees}deg)`,
      });
      play(".face[data-old]", [at(0), at(180)], { fill: "both", ...EASE.die });
      play(".face:not([data-old])", [at(-180), at(0)], EASE.die);
      play(".cap-body", [at(0), at(180)], EASE.die);
      play(
        ".turned",
        [
          { opacity: 0 },
          { opacity: 1, offset: 0.16 },
          { opacity: 1, offset: 0.45 },
          { opacity: 0 },
        ],
        { duration: FLASH, easing: "linear" },
      );
    }
    film.touch(from.x, from.y, wave.was.size > 2 ? 1.2 : 0.7);
    const timer = window.setTimeout(
      () => setWave(({ id }) => ({ was: new Map(), id })),
      longest + FLASH,
    );
    return () => {
      window.clearTimeout(timer);
      running.forEach((animation) => animation.cancel());
    };
    // The wave belongs to the moment it started in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wave.id]);

  // A key on the real keyboard sends a ring from where it lies.
  useEffect(() => {
    for (const position of live ?? []) {
      const box = board.current
        ?.querySelector(`[data-key="${position}"]`)
        ?.getBoundingClientRect();
      if (box) {
        film.touch(box.left + box.width / 2, box.top + box.height / 2, 1);
      }
    }
  }, [live]);

  // ---- One gesture handler ------------------------------------------------------

  const keyAt = (x: number, y: number) => {
    const element = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-key]");
    return element && board.current?.contains(element)
      ? Number(element.dataset.key)
      : undefined;
  };

  /** Press picks, dragging a key swaps, dragging the desk selects. */
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !onPick) return;
    const start = { x: event.clientX, y: event.clientY };
    const from = keyAt(start.x, start.y);
    const add = event.metaKey || event.ctrlKey;
    const { shiftKey } = event;
    const byTouch = event.pointerType === "touch";
    let moving = false;

    const move = (next: globalThis.PointerEvent) => {
      const far =
        Math.hypot(next.clientX - start.x, next.clientY - start.y) > 7;
      if (!moving && !far) return;
      if (from !== undefined && onSwap && !byTouch) {
        moving = true;
        const over = keyAt(next.clientX, next.clientY);
        setDrag({
          from,
          x: next.clientX,
          y: next.clientY,
          over: over === from ? undefined : over,
        });
      } else if (from === undefined && onArea && !byTouch) {
        moving = true;
        setArea(
          new DOMRect(
            Math.min(start.x, next.clientX),
            Math.min(start.y, next.clientY),
            Math.abs(next.clientX - start.x),
            Math.abs(next.clientY - start.y),
          ),
        );
      }
    };
    const up = (last: globalThis.PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setDrag(undefined);
      setArea(undefined);
      if (last.type === "pointercancel") return;
      if (!moving) {
        if (from === undefined) onEmpty?.();
        else onPick(from, { shift: shiftKey, add });
        return;
      }
      if (from !== undefined) {
        const to = keyAt(last.clientX, last.clientY);
        if (to !== undefined && to !== from) onSwap?.(from, to);
        return;
      }
      const left = Math.min(start.x, last.clientX);
      const right = Math.max(start.x, last.clientX);
      const top = Math.min(start.y, last.clientY);
      const bottom = Math.max(start.y, last.clientY);
      const inside = [
        ...(board.current?.querySelectorAll<HTMLElement>("[data-key]") ?? []),
      ]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          const x = box.left + box.width / 2;
          const y = box.top + box.height / 2;
          return x > left && x < right && y > top && y < bottom;
        })
        .map((element) => Number(element.dataset.key));
      if (inside.length > 0) onArea?.(inside);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  /** Nothing lies in the middle: two halves, with a gap for the light. */
  const isSplit = useMemo(() => {
    const middle = bounds.x + bounds.width / 2;
    return shape.keys.every(({ cx, w, h, r }) => {
      const angle = (Math.abs(r) * Math.PI) / 180;
      const half = (w * Math.cos(angle) + h * Math.sin(angle)) / 2;
      // Turned thumb keys lean towards each other, the light fits in between.
      return Math.abs(cx - middle) > half - (r ? 14 : 0);
    });
  }, [bounds, shape.keys]);
  const origin = board.current?.getBoundingClientRect();
  const flag = (on: boolean | undefined) => (on ? "" : undefined);

  return (
    <div className="stage" onPointerDown={onPointerDown}>
      <div
        ref={board}
        className="board"
        role="group"
        aria-label={label}
        data-searching={flag(searching)}
        data-placing={flag(placing)}
        data-still={flag(still)}
        data-small={flag(unit < SMALL_KEY / 100)}
        onPointerLeave={() => onHover?.(undefined)}
        style={
          {
            "--u": `${unit}px`,
            "--bw": bounds.width,
            "--bh": bounds.height,
            width: bounds.width * unit,
            height: bounds.height * unit,
          } as CSSProperties
        }
      >
        {shape.keys.map((key, position) => {
          const entry = keys[position];
          if (!entry) return null;
          const { view } = entry;
          const shown = seen(entry);
          const through = view.kind === "through";
          const isSelected = Boolean(selected?.has(position));
          const isChanged = Boolean(changed?.has(position));
          const isDrying = Boolean(drying?.has(position)) && !isChanged;
          const was = wave.was.get(position);
          const title = through ? `See-through: ${shown.title}` : view.title;
          return (
            <button
              key={position}
              type="button"
              className="key"
              data-key={position}
              data-through={flag(through)}
              data-none={flag(view.kind === "none")}
              data-selected={flag(isSelected)}
              data-changed={flag(isChanged)}
              data-drying={flag(isDrying)}
              data-live={flag(live?.has(position))}
              data-heard={flag(heard?.has(position))}
              data-lit={flag(lit?.has(position))}
              data-later={flag(Boolean(entry.later) && !isPreview)}
              data-via={flag(via?.has(position))}
              data-drop={flag(drag?.over === position)}
              aria-label={`Key ${position + 1}: ${title}${isChanged ? ", not saved" : ""}`}
              aria-pressed={onPick ? isSelected : undefined}
              tabIndex={onPick && (tabStop ?? 0) === position ? 0 : -1}
              title={`${title}${isChanged && !isPreview ? ". Not saved yet" : ""}${entry.later && !isPreview ? `. Later: ${entry.later}` : ""}`}
              // A screen reader clicks without a pointer. Real clicks are handled
              // by the board, together with dragging.
              onClick={(event) => {
                if (event.detail === 0) {
                  onPick?.(position, { shift: false, add: false });
                }
              }}
              onPointerEnter={() => onHover?.(position)}
              onKeyDown={(event) => {
                // Space picks. Enter is left to the page: it starts listening.
                if (event.key === "Enter") event.preventDefault();
              }}
              style={
                {
                  "--x": key.x - bounds.x,
                  "--y": key.y - bounds.y,
                  "--w": key.w,
                  "--h": key.h,
                  "--r": key.r ? `${key.r}deg` : undefined,
                  "--ox": key.r ? `calc(${key.ox} * var(--u))` : undefined,
                  "--oy": key.r ? `calc(${key.oy} * var(--u))` : undefined,
                  "--far": Math.min(
                    1,
                    Math.abs(key.cx - (bounds.x + bounds.width / 2)) /
                      (bounds.width / 2),
                  ),
                } as CSSProperties
              }
            >
              <span className="cap-body" aria-hidden="true">
                {(isChanged || isDrying) && !isSelected && !isPreview && (
                  <Film edge />
                )}
                {(isSelected ||
                  heard?.has(position) ||
                  (isPreview && isChanged)) && <Film />}
                {was && (
                  <span className="turned" key={wave.id}>
                    <Film die />
                  </span>
                )}
              </span>
              {was && <Face key={wave.id} entry={was} old />}
              <Face entry={entry} />
            </button>
          );
        })}

        {isSplit && Boolean(drying?.size) && (
          <span className="cut" aria-hidden="true" />
        )}
        {area && origin && (
          <div
            className="marquee"
            style={{
              left: area.x - origin.x,
              top: area.y - origin.y,
              width: area.width,
              height: area.height,
            }}
          />
        )}
        {drag && keys[drag.from] && (
          <div className="carried" style={{ left: drag.x, top: drag.y }}>
            <span className="cap" data-lifted="">
              <Film />
              <span>{seen(keys[drag.from]).main || "See-through"}</span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
