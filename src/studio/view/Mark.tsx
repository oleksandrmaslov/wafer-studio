// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import logo from "../../../assets/wafer-logo.svg?raw";
import w from "../../../assets/wafer-w.svg?raw";

/*
 * The drawing has one place, the files in assets/. They come from the design tool
 * as they are, and everything else is made from them, see assets/README.md.
 */
const read = (svg: string) => {
  const box = /viewBox="([^"]+)"/.exec(svg)?.[1] ?? "0 0 1 1";
  const [, , width, height] = box.split(/[\s,]+/).map(Number);
  return {
    box,
    ratio: width / height,
    paths: [...svg.matchAll(/\sd="([^"]+)"/g)].map(([, d]) => d),
  };
};
const W = read(w);
const LOGO = read(logo);

function Drawing({ of, height }: { of: typeof W; height: number }) {
  return (
    <svg
      viewBox={of.box}
      width={height * of.ratio}
      height={height}
      fill="currentColor"
      fillRule="evenodd"
      aria-hidden="true"
    >
      {of.paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/** The W alone, where the name of the keyboard stands next to it. */
export const Mark = ({ height = 24 }: { height?: number }) => (
  <Drawing of={W} height={height} />
);

/**
 * Wafer Studio. Only the first word is the logo. The second one is what this product
 * is called, so it is plain text, or it would read as a part of the sign.
 */
export function Logo({ height = 26 }: { height?: number }) {
  return (
    <span className="logo" role="img" aria-label="Wafer Studio">
      <Drawing of={LOGO} height={height} />
      <span aria-hidden="true">Studio</span>
    </span>
  );
}
