// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { Check } from "lucide-react";
import type { Rule } from "../../layouts/adapt";
import { Cap } from "../view/parts";
import type { useAdapt } from "./useAdapt";

const MOST_CAPS = 12;

/** What got another place, as keys, and where it is now. It can be switched off. */
export function RuleRow({
  rule: { id, isOff, what, where },
  viewOf,
  point,
  onFlip,
}: {
  rule: Rule;
  viewOf: ReturnType<typeof useAdapt>["viewOf"];
  point?: object;
  onFlip: () => void;
}) {
  const views = what.map(viewOf);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={!isOff}
      aria-label={`${views.map(({ title }) => title).join(", ")}: ${where}`}
      {...point}
      onClick={onFlip}
      data-rule={id}
    >
      <i aria-hidden="true">
        {!isOff && <Check size={14} strokeWidth={2.5} />}
      </i>
      <span>
        <span className="g-caps">
          {views.slice(0, MOST_CAPS).map((view, index) => (
            <Cap key={index} view={view} />
          ))}
          {views.length > MOST_CAPS && (
            <b>and {views.length - MOST_CAPS} more</b>
          )}
        </span>
        <small>{where}</small>
      </span>
    </button>
  );
}
