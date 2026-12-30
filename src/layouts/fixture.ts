// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { createBoardFixture, type BoardFixture } from "../boards";
import { nameOf, type Opened } from ".";
import { boardName } from "./read/picture";

/**
 * A demo keyboard with somebody's layout on it. Its firmware is theirs too, so what
 * they wrote themselves keeps its name, and nothing on it is missing.
 */
export function fixtureOf({
  behaviors,
  keymap,
  layout,
  physical,
}: Opened): BoardFixture {
  const { board: id = "corne", shape = 0 } = layout;
  const board = createBoardFixture(id);
  const isOwn = !layout.board;
  const name = isOwn ? boardName(layout.file) : board.deviceInfo.name;
  return {
    ...board,
    label: `${name}, ${nameOf(layout)}`,
    deviceInfo: {
      ...board.deviceInfo,
      name,
      // Its versions are kept apart from those of the demo keyboard.
      serialNumber: new TextEncoder().encode(`demo-${id}-${layout.repo}`),
    },
    behaviors,
    ...(isOwn
      ? { physicalLayouts: [physical], moveToLayout: undefined }
      : undefined),
    activePhysicalLayoutIndex: isOwn ? 0 : shape,
    keymap: { ...keymap, availableLayers: 4 },
  };
}
