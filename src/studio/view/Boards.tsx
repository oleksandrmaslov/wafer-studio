// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { type CSSProperties } from "react";
import { BOARDS, drawBoard } from "../../boards";
import { BoardPicture } from "../../boards/BoardPicture";
import { Pill } from "./Pill";
import "./hello.css";

const SIZES = new Map(BOARDS.map(({ id, keys }) => [id, drawBoard(keys).box]));

/** The demo keyboards in the panel. All pictures have the same scale. */
export function Boards({
  current,
  onChoose,
}: {
  current?: string;
  onChoose: (boardId: string) => void;
}) {
  return (
    <div className="boards has-pill" role="group" aria-label="Demo keyboards">
      <Pill accent chosen='[aria-pressed="true"]' now={current} />
      {BOARDS.map(({ id, name, note, keys }) => {
        const size = SIZES.get(id);
        return (
          <button
            key={id}
            type="button"
            title={note}
            aria-pressed={id === current}
            style={
              {
                "--w": (size?.width ?? 0) / 100,
                "--h": (size?.height ?? 0) / 100,
              } as CSSProperties
            }
            onClick={() => onChoose(id)}
          >
            <BoardPicture keys={keys} className="boards-picture" />
            <span>
              {name}
              <small>{keys.length} keys</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}
