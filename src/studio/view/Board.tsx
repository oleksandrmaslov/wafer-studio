// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import type { BoardKey, BoardProps } from "../desk";
import { Film } from "../light/Film";
import { KeyLight, type KeyLook } from "../light/keys";
import {
  delayFrom,
  EASE,
  onTheme,
  isStill,
  originOf,
  type Point,
} from "../light/motion";
import type { KeyView } from "../model/view";
import { WayMark } from "../workshop/gestures";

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
    ? `${key.view.kind === "through"}|${key.view.kind === "none"}|${seen(key).main}|${seen(key).sub ?? ""}|${seen(key).way ?? ""}`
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
      {view.way && <WayMark way={view.way} />}
      <span className="main">{view.main}</span>
      {view.sub && <span className="sub">{view.sub}</span>}
    </span>
  );
}

/** Until everything lies again, after the last key has started. */
const LONG = 640;
/** A few keys may shine when they turn. A whole layer does it quietly, and a key
    that only makes room hardly at all. */
const FEW = 3;
const SHINE = { few: 0.8, many: 0.4, aside: 0.14 } as const;

/** Half of what is written on a key, roughly. The light is deep around it. */
function wordsOn(entry: BoardKey, unit: number) {
  const view = seen(entry);
  const size = (view.char ? 35 : legendSize(view) * 1.04) * unit;
  const longest = Math.max(
    1,
    ...view.main.split(/[\s/]+/).map((part) => [...part].length),
  );
  return {
    w: Math.min(44 * unit, longest * size * 0.3),
    h: size * 0.5 + (view.sub ? 9 * unit : 0),
  };
}
const capOf = ({ view }: BoardKey) =>
  view.kind === "through" || view.kind === "none" ? "--through" : "--key";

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
    isBefore,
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

  // ---- The light under the keys -------------------------------------------------

  const canvas = useRef<HTMLCanvasElement>(null);
  const light = useRef<KeyLight>();
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const made = new KeyLight(element, (position, isWorn) =>
      board.current
        ?.querySelector(`[data-key="${position}"]`)
        ?.toggleAttribute("data-worn", isWorn),
    );
    light.current = made;
    const stop = onTheme(() => made.forgetColours());
    return () => {
      stop();
      made.close();
      light.current = undefined;
    };
  }, []);
  useLayoutEffect(() => {
    light.current?.place(
      shape.keys.map((key) => ({
        x: (key.cx - bounds.x) * unit,
        y: (key.cy - bounds.y) * unit,
        w: (key.w - 6) * unit,
        h: (key.h - 6) * unit,
        angle: (key.r * Math.PI) / 180,
        radius: 15 * unit,
        edge: Math.max(2, 4 * unit),
      })),
      bounds.width * unit,
      bounds.height * unit,
    );
  }, [bounds, shape.keys, unit]);
  useLayoutEffect(() => {
    keys.forEach((entry, position) => {
      const isChanged = Boolean(changed?.has(position));
      const cap = capOf(entry);
      const look: KeyLook = {
        wears: "nothing",
        words: wordsOn(entry, unit),
        cap: `var(${cap})`,
        capOver: `var(${cap}-over)`,
      };
      if (live?.has(position) || lit?.has(position)) look.wears = "nothing";
      else if (
        selected?.has(position) ||
        heard?.has(position) ||
        (isPreview && isChanged && !isBefore)
      ) {
        look.wears = "all";
      } else if (isChanged) look.wears = "edge";
      else if (drying?.has(position)) {
        // Saved: the edges go in the order of the light in the gap.
        const { cx } = shape.keys[position];
        const far = Math.abs(cx - (bounds.x + bounds.width / 2));
        look.delay = 260 + Math.min(1, far / (bounds.width / 2)) * 320;
        look.ease = 130;
      }
      light.current?.look(position, look);
    });
  });

  useLayoutEffect(() => {
    if (wave.id === 0 || wave.was.size === 0 || isStill()) return;
    const isMany = wave.was.size > FEW;
    const from = (isMany && source?.()) || originOf();
    const longest = isMany ? 420 : 170;
    // Read everything first. Whoever reads after writing waits for the layout.
    const lies = board.current?.getBoundingClientRect();
    const elements = new Map(
      [
        ...(board.current?.querySelectorAll<HTMLElement>("[data-key]") ?? []),
      ].map((element) => [Number(element.dataset.key), element]),
    );
    const running: Animation[] = [];
    for (const [position, before] of wave.was) {
      const key = shape.keys[position];
      const element = elements.get(position);
      if (!key || !element || !lies) continue;
      const delay = delayFrom(
        from,
        {
          x: lies.left + (key.cx - bounds.x) * unit,
          y: lies.top + (key.cy - bounds.y) * unit,
        },
        longest,
      );
      light.current?.turn(
        position,
        delay,
        !isMany
          ? SHINE.few
          : changed?.has(position) || selected?.has(position)
            ? SHINE.many
            : SHINE.aside,
        `var(${capOf(before)})`,
      );
      const at = (degrees: number) => ({
        transform: `perspective(${(key.h - 6) * unit * 6}px) rotateX(${degrees}deg)`,
      });
      for (const face of element.querySelectorAll(".face")) {
        const isOld = face.hasAttribute("data-old");
        running.push(
          face.animate(isOld ? [at(0), at(180)] : [at(-180), at(0)], {
            delay,
            fill: isOld ? "both" : "backwards",
            ...EASE.die,
          }),
        );
      }
    }
    const timer = window.setTimeout(
      () => setWave(({ id }) => ({ was: new Map(), id })),
      longest + LONG,
    );
    return () => {
      window.clearTimeout(timer);
      running.forEach((animation) => animation.cancel());
    };
    // The wave belongs to the moment it started in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wave.id]);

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
    light.current?.press(from);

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
      light.current?.press(undefined);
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
  const isSmall = unit < SMALL_KEY / 100;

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
        data-small={flag(isSmall)}
        onPointerLeave={() => {
          light.current?.over(undefined);
          onHover?.(undefined);
        }}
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
        <canvas ref={canvas} className="board-light" aria-hidden="true" />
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
          const later = isPreview ? undefined : entry.later;
          // A key says itself what it does. Only what has no room on it is left.
          const hint = later
            ? `Later: ${later}`
            : isSmall && (shown.sub ?? shown.how)
              ? title
              : undefined;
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
              data-later={flag(Boolean(later))}
              data-via={flag(via?.has(position))}
              data-drop={flag(drag?.over === position)}
              aria-label={`Key ${position + 1}: ${title}${isChanged ? ", not saved" : ""}${later ? `. Later: ${later}` : ""}`}
              aria-pressed={onPick ? isSelected : undefined}
              tabIndex={onPick && (tabStop ?? 0) === position ? 0 : -1}
              title={hint}
              // A screen reader clicks without a pointer. Real clicks are handled
              // by the board, together with dragging.
              onClick={(event) => {
                if (event.detail === 0) {
                  onPick?.(position, { shift: false, add: false });
                }
              }}
              onPointerEnter={() => {
                light.current?.over(position);
                onHover?.(position);
              }}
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
                } as CSSProperties
              }
            >
              <span className="cap-body" aria-hidden="true" />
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
