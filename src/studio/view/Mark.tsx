// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

const W_MARK = "M45 72V148A51 51 0 0 0 147 148V72M147 97A50 50 0 0 0 247 97V22";

export function Mark({ height = 20 }: { height?: number }) {
  return (
    <svg
      viewBox="19 21 256 206"
      width={(height * 256) / 206}
      height={height}
      aria-hidden="true"
    >
      <path d={W_MARK} fill="none" stroke="currentColor" strokeWidth="50" />
    </svg>
  );
}
