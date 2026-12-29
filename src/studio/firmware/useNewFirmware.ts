// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Keymap } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { useCallback, useEffect, useMemo } from "react";
import { bindingEquals } from "../../keyboard/keymapDraft";
import type { OwnCode } from "../code/own";
import type { Catalog } from "../model/intent";
import { readKeymapFile } from "../model/keymapFile";
import type { Editor } from "../useEditor";
import type { Firmware } from "./useFirmware";

/** How many keys are not what the keymap of the firmware says. */
function countDifferent(
  source: string,
  keymap: Keymap,
  catalog: Catalog,
): number | undefined {
  try {
    const { layers } = readKeymapFile(source, keymap, catalog);
    let count = 0;
    layers.forEach(({ bindings }, index) => {
      const own = keymap.layers[index]?.bindings;
      bindings.forEach((binding, position) => {
        if (!binding) return;
        if (!own?.[position] || !bindingEquals(own[position], binding)) {
          count += 1;
        }
      });
    });
    return count + Math.max(0, keymap.layers.length - layers.length);
  } catch {
    return undefined;
  }
}

/**
 * After a new firmware the keyboard goes on with what was saved before. ZMK keeps
 * each saved key under the number of its layer, so a keymap with another order
 * even gets them on the wrong layers. Whoever flashes has to say once that the
 * new keymap counts, and this is about noticing when.
 */
export function useNewFirmware({
  editor,
  firmware,
  own,
  onUsed,
  patch,
}: {
  editor: Editor;
  firmware: Firmware;
  own: OwnCode;
  onUsed: () => void;
  /** Remembers something about the files that is no edit of them. */
  patch: (part: Partial<OwnCode>) => void;
}) {
  const { catalog, keymap, resetKeyboard } = editor;
  const { files, state } = firmware;

  /** Another firmware has another one. It cannot tell more than there is. */
  const now = useMemo(() => {
    if (!keymap || state === "asking") return undefined;
    const names = Object.values(catalog.behaviors)
      .map(({ displayName }) => displayName)
      .sort();
    const room = keymap.layers.length + keymap.availableLayers;
    return [room, ...names, files.keymap?.crc32 ?? ""].join("|");
  }, [catalog.behaviors, files.keymap, keymap, state]);

  const source = files.tree?.text ?? files.keymap?.text;
  const differs = useMemo(
    () =>
      source && keymap ? countDifferent(source, keymap, catalog) : undefined,
    [catalog, keymap, source],
  );

  // One that tells is known from the first time, also when nobody downloads.
  const { seen } = own;
  useEffect(() => {
    if (state === "telling" && now && seen === undefined) patch({ seen: now });
  }, [now, patch, seen, state]);

  const isNew = now !== undefined && seen !== undefined && seen !== now;
  // With the same keys on both sides there is nothing to decide.
  const isThere = isNew && differs !== 0;
  useEffect(() => {
    if (isNew && !isThere) {
      patch({ isSent: undefined, later: [], seen: now, spare: undefined });
    }
  }, [isNew, isThere, now, patch]);

  const use = useCallback(async () => {
    await resetKeyboard();
    patch({ isSent: undefined, later: [], seen: now, spare: undefined });
    onUsed();
  }, [now, onUsed, patch, resetKeyboard]);

  const keepSaved = useCallback(
    () => patch({ isSent: undefined, seen: now }),
    [now, patch],
  );
  const markSent = useCallback(
    () => patch({ isSent: true, seen: now }),
    [now, patch],
  );

  return {
    differs,
    isSent: Boolean(own.isSent),
    isThere,
    keepSaved,
    markSent,
    use,
  };
}
