// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect } from "react";
import type { Opened } from "../../layouts";
import { moveTo } from "../../layouts/move";
import type { Assistant } from "../assistant/useAssistant";
import { readProposal } from "../assistant/proposal";
import { readGrid } from "../model/ready";
import type { StudioModel } from "../useStudio";
import { writeAddress } from "./address";

const count = (number: number, word: string) =>
  `${number} ${word}${number === 1 ? "" : "s"}`;

/** The way from the gallery to a keyboard. */
export function useGallery(studio: StudioModel, assistant: Assistant) {
  const { gallery, isReady, setGallery } = studio;
  const { offer } = assistant;

  useEffect(() => writeAddress(gallery), [gallery]);

  const use = useCallback(
    (opened: Opened) => {
      setGallery(undefined);
      const { editor, keymap, openLayoutOf, reading, setSaid } = studio;
      if (!isReady || !keymap || !editor.layout) {
        openLayoutOf(opened);
        return;
      }
      const grid = readGrid(reading, editor.layout);
      if (!grid) {
        setSaid("This keyboard has no letters, so nothing of it fits.");
        return;
      }
      const moved = moveTo(opened, keymap, editor.layout, grid);
      // A firmware only does what was built into it.
      const keys = moved.keys.filter(
        (key) =>
          readProposal(studio, [key], moved.newLayers).problems.length === 0,
      );
      offer({
        title: `Layout by ${opened.layout.by}`,
        keys,
        newLayers: moved.newLayers,
        renames: moved.renames,
      });
      const missing = moved.keys.length - keys.length;
      const left = [
        missing > 0 && `${count(missing, "key")} your firmware can't do`,
        moved.left > 0 && `${count(moved.left, "layer")} without room`,
      ].filter(Boolean);
      setSaid(left.length > 0 ? `Left out: ${left.join(", ")}.` : undefined);
    },
    [isReady, offer, setGallery, studio],
  );
  return { use };
}
