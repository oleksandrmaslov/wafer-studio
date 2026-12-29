// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../view/kit";
import type { Words } from "./model";

/** Asks the big keyboard for keys. Studio lights them and calls back. */
export interface KeyPick {
  positions: number[];
  onChange: (positions: number[]) => void;
  /** What they are for, for the sentence under the keyboard. */
  label: string;
}
export type OnPickKeys = (pick: KeyPick | undefined) => void;

/**
 * Keys chosen where they are: on the keyboard. The panel only shows which, and
 * whether it is listening to the board.
 */
export function KeysField({
  label,
  positions,
  words,
  startsOpen,
  onChange,
  onPickKeys,
}: {
  label: string;
  positions: number[];
  words: Words;
  startsOpen?: boolean;
  onChange: (positions: number[]) => void;
  onPickKeys: OnPickKeys;
}) {
  const [isPicking, setPicking] = useState(Boolean(startsOpen));
  const change = useRef(onChange);
  change.current = onChange;
  const pick = useRef(onPickKeys);
  pick.current = onPickKeys;

  useEffect(() => {
    if (!isPicking) return;
    pick.current({
      positions,
      label,
      onChange: (next) => change.current(next),
    });
  }, [isPicking, label, positions]);
  useEffect(() => {
    if (!isPicking) return;
    return () => pick.current(undefined);
  }, [isPicking]);

  return (
    <div className="w-keys" data-picking={isPicking ? "" : undefined}>
      <div>
        {positions.map((position) => (
          <button
            key={position}
            type="button"
            className="cap"
            title={`Key ${position} in the keymap. Click to take it out.`}
            aria-label={`Take out ${words.keyLabel(position)}`}
            onClick={() => onChange(positions.filter((at) => at !== position))}
          >
            <span>{words.keyLabel(position)}</span>
            <X size={14} aria-hidden="true" />
          </button>
        ))}
        {positions.length === 0 && (
          <span>
            {isPicking ? "Click them on the keyboard" : "No keys yet"}
          </span>
        )}
      </div>
      <Button
        kind="tinted"
        aria-pressed={isPicking}
        onClick={() => setPicking(!isPicking)}
      >
        {isPicking ? "Done" : positions.length > 0 ? "Change" : "Pick keys"}
      </Button>
    </div>
  );
}
