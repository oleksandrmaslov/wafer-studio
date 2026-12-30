// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * How a key is used, as a picture. Time runs from left to right on a thin line.
 *
 *   filled      this key
 *   outlined    another key
 *   dot         a tap
 *   bar         a hold
 *   line        something stays on, and ends where the line ends
 *   pale        it can also be this
 *   two rows    two keys at the same time
 */

import type { CSSProperties, ReactNode, SVGProps } from "react";
import type { LayerMode } from "../model/intent";
import "./gestures.css";

export type GestureKind =
  | "tap"
  | "hold"
  | "tap-hold"
  | "sticky"
  | "toggle"
  | "stay"
  | "tap-dance"
  | "combo"
  | "macro"
  | "morph"
  | "repeat"
  | "word"
  | "nothing"
  | "see-through"
  /** Only in the workshop. */
  | "timing"
  | "overlap"
  | "knob";

const MID = 8;
const HIGH = 3.5;
const LOW = 12.5;

/** When it happens is where it stands. The motion on hover follows it. */
const when = (x: number) => ({ "--x": x }) as CSSProperties;

interface MarkProps {
  x: number;
  y?: number;
  /** It can also be this. */
  pale?: boolean;
  /** Another key, not this one. */
  other?: boolean;
}

const Dot = ({ x, y = MID, pale, other }: MarkProps) => (
  <circle
    className="g-dot"
    cx={x}
    cy={y}
    r={other ? 2.75 : 3.5}
    data-pale={pale ? "" : undefined}
    data-other={other ? "" : undefined}
    style={when(x)}
  />
);

const Bar = ({ x, y = MID, to, pale, other }: MarkProps & { to: number }) => {
  const half = other ? 2.75 : 3.5;
  return (
    <rect
      className="g-bar"
      x={x - half}
      y={y - half}
      width={to - x + half * 2}
      height={half * 2}
      rx={half}
      data-pale={pale ? "" : undefined}
      data-other={other ? "" : undefined}
      style={when(x)}
    />
  );
};

const Line = ({ x, y = MID, to }: MarkProps & { to: number }) => (
  <path className="g-line" d={`M${x} ${y}H${to}`} style={when(x)} />
);

/** Time, where nothing happens. */
const Time = ({ from = 0, to = 40 }: { from?: number; to?: number }) => (
  <path className="g-time" d={`M${from} ${MID}H${to}`} />
);

const PICTURES: Record<GestureKind, ReactNode> = {
  tap: (
    <>
      <Time from={11} />
      <Dot x={4} />
    </>
  ),
  hold: (
    <>
      <Time from={31} />
      <Bar x={4} to={24} />
    </>
  ),
  "tap-hold": (
    <>
      <Time from={31} />
      <Bar x={4} to={24} pale />
      <Dot x={4} />
    </>
  ),
  sticky: (
    <>
      <Time from={28} />
      <Line x={4} to={18.25} />
      <Dot x={4} />
      <Dot x={21} other />
    </>
  ),
  toggle: (
    <>
      <Line x={4} to={36} />
      <Dot x={4} />
      <Dot x={36} />
    </>
  ),
  stay: (
    <>
      <Line x={4} to={37} />
      <Dot x={4} />
      <path className="g-mark" d="m33.5 4.5 3.5 3.5-3.5 3.5" />
    </>
  ),
  "tap-dance": (
    <>
      <Time from={32} />
      <Dot x={4} />
      <Dot x={14.5} pale />
      <Dot x={25} pale />
    </>
  ),
  combo: (
    <>
      <Time from={11} />
      <Dot x={4} y={HIGH} />
      <Dot x={4} y={LOW} />
    </>
  ),
  macro: (
    <>
      <Dot x={4} />
      <Dot x={17} other />
      <Dot x={26.5} other />
      <Dot x={36} other />
    </>
  ),
  morph: (
    <>
      <Time from={34} />
      <Bar x={3.5} y={HIGH} to={27} other />
      <Dot x={15.25} y={LOW} />
    </>
  ),
  repeat: (
    <>
      <Time from={28} />
      <Line x={6.75} to={21} />
      <Dot x={4} other />
      <Dot x={21} />
    </>
  ),
  word: (
    <>
      <Line x={4} y={HIGH} to={36} />
      <Dot x={4} y={HIGH} />
      <Dot x={14} y={LOW} other />
      <Dot x={23.5} y={LOW} other />
      <Dot x={33} y={LOW} other />
    </>
  ),
  nothing: <Time />,
  timing: (
    <>
      <Time from={31} />
      <Bar x={4} to={24} pale />
      <path
        className="g-from"
        d="M13 4.5H24a3.5 3.5 0 0 1 0 7H13Z"
        style={when(13)}
      />
      <path className="g-mark" d="M13 1V15" />
    </>
  ),
  overlap: (
    <>
      <Bar x={3.5} y={HIGH} to={18} other />
      <Bar x={11} y={LOW} to={18} other />
      <Line x={28} to={40} />
      <Dot x={28} />
    </>
  ),
  knob: (
    <>
      <circle className="g-ring" cx={20} cy={8} r={6.75} />
      <path className="g-mark" d="M20 1.5V6.5" />
      <path className="g-way" d="M9.5 5 6 8l3.5 3M30.5 5 34 8l-3.5 3" />
    </>
  ),
  "see-through": (
    <>
      <Time from={11} />
      <circle className="g-through" cx={4} cy={MID} r={3} />
    </>
  ),
};

/** 40 by 16, in the colour of the words around it. */
export function Gesture({
  kind,
  className,
}: {
  kind: GestureKind;
  className?: string;
}) {
  return (
    <svg
      className={className ? `gesture ${className}` : "gesture"}
      width={40}
      height={16}
      viewBox="0 0 40 16"
      fill="none"
      aria-hidden="true"
      data-kind={kind}
    >
      {PICTURES[kind]}
    </svg>
  );
}

/** The same pictures for the corner of a key: only what is not like always. */
const MARKS: Record<LayerMode, ReactNode> = {
  hold: <Bar x={4} y={4} to={16} />,
  next: (
    <>
      <Dot x={4} y={4} />
      <Dot x={16} y={4} other />
    </>
  ),
  toggle: (
    <>
      <Line x={4} y={4} to={16} />
      <Dot x={4} y={4} />
      <Dot x={16} y={4} />
    </>
  ),
  switch: (
    <>
      <Line x={4} y={4} to={18} />
      <Dot x={4} y={4} />
      <path className="g-mark" d="m15.5.75 3.25 3.25-3.25 3.25" />
    </>
  ),
};

export function WayMark({
  way,
  ...place
}: { way: LayerMode } & Pick<
  SVGProps<SVGSVGElement>,
  "x" | "y" | "width" | "height" | "color"
>) {
  return (
    <svg
      className="gesture way-mark"
      viewBox="0 0 20 8"
      fill="none"
      aria-hidden="true"
      data-way={way}
      {...place}
    >
      {MARKS[way]}
    </svg>
  );
}
