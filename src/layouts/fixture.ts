// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { createBoardFixture, type BoardFixture } from "../boards";
import type { Opened } from ".";

/**
 * A demo keyboard with somebody's layout on it. Its firmware is theirs too, so what
 * they wrote themselves keeps its name, and nothing on it is missing.
 */
export function fixtureOf({ behaviors, keymap, layout }: Opened): BoardFixture {
  const board = createBoardFixture(layout.board);
  return {
    ...board,
    label: `${board.deviceInfo.name}, ${layout.by}`,
    deviceInfo: {
      ...board.deviceInfo,
      // Its versions are kept apart from those of the demo keyboard.
      serialNumber: new TextEncoder().encode(
        `demo-${layout.board}-${layout.repo}`,
      ),
    },
    behaviors,
    activePhysicalLayoutIndex: layout.shape,
    keymap: { ...keymap, availableLayers: 4 },
  };
}
