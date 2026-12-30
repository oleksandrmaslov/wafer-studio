// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { Code, Keyboard } from "lucide-react";
import { linkTo, type Layout } from "../../layouts";
import { Way } from "../view/Hello";
import { plural } from "./plural";

export function Facts({
  layout,
  onUse,
}: {
  layout: Layout;
  onUse?: () => void;
}) {
  const { combos, keys, layers, letters, licence, repo, whose } = layout;
  const facts = [
    letters || "Own letters",
    plural(keys, "key"),
    plural(layers.length, "layer"),
    combos > 0 && plural(combos, "combo"),
  ].filter(Boolean);
  return (
    <>
      <ul className="g-facts">
        {facts.map((fact) => (
          <li key={String(fact)}>{fact}</li>
        ))}
      </ul>
      {onUse && (
        <Way
          isMain
          icon={<Keyboard size={22} aria-hidden="true" />}
          title="Open in Studio"
          onUse={onUse}
        />
      )}
      <Way
        icon={<Code size={22} aria-hidden="true" />}
        title={repo}
        text={[licence, whose].filter(Boolean).join(" ")}
        href={linkTo(layout)}
        isAway
      />
    </>
  );
}
