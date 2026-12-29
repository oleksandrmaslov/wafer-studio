// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { withArrows } from "./arrows";

/** Changes a setting: one of a few. */
export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly {
    id: T;
    label: string;
    title?: string;
    disabled?: boolean;
    /** Too long for half of the line. */
    isWide?: boolean;
  }[];
  value: T | undefined;
  onChange: (id: T) => void;
}) {
  const active = options.some(({ id }) => id === value)
    ? value
    : options[0]?.id;
  return (
    <div
      className="choice"
      role="radiogroup"
      aria-label={label}
      onKeyDown={withArrows}
    >
      {options.map(({ id, isWide, label: name, title, disabled }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={id === value}
          tabIndex={id === active ? 0 : -1}
          title={title}
          data-wide={isWide ? "" : undefined}
          disabled={disabled}
          onClick={() => onChange(id)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
