// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { KeyView } from "../model/view";
import { Film } from "../light/Film";
import type { Action } from "./kit";

const flag = (on: boolean | undefined) => (on ? "" : undefined);

/** A key of the board, small. Flat like the board and with the same legend. */
export function Cap({
  view,
  text,
  film,
  large,
}: {
  view?: KeyView;
  text?: string;
  /** Not saved yet. The number says which piece of the film it wears. */
  film?: number;
  large?: boolean;
}) {
  const empty = view?.kind === "through" || view?.kind === "none";
  const second = view?.sub ?? view?.how;
  const main =
    text ??
    (view?.kind === "through"
      ? "See-through"
      : view?.kind === "none"
        ? "Nothing"
        : view?.main ?? "");
  return (
    <span
      className="cap"
      data-film={flag(film !== undefined)}
      data-empty={flag(empty)}
      data-large={flag(large)}
      data-char={flag([...main].length === 1)}
    >
      <span>{main}</span>
      {film !== undefined && <Film />}
      {second && !empty && text === undefined && <small>{second}</small>}
    </span>
  );
}

/** What else can be done with the thing that is open. Always four, always here. */
export function Tools({ label, items }: { label: string; items: Action[] }) {
  return (
    <div className="tools" role="group" aria-label={label}>
      {items.map(({ id, label: name, icon, title, isOn, disabled, onUse }) => (
        <button
          key={id}
          type="button"
          title={title}
          aria-pressed={isOn}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onUse}
        >
          {icon}
          <span>{name}</span>
        </button>
      ))}
    </div>
  );
}
