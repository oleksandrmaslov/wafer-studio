// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* For the tests: the lists of the gallery, and every layout that is in the repository. */
import { keyOf, openLayout, type Content, type Layout } from ".";
import found from "./found.json";
import kept from "./kept.json";

export const LAYOUTS = found.layouts as unknown as Layout[];
export const CONTENTS = kept.contents as unknown as Record<string, Content>;

const isKept = (layout: Layout) => CONTENTS[keyOf(layout)] !== undefined;
export const OPENED = LAYOUTS.filter(isKept).map((layout) =>
  openLayout(layout, CONTENTS[keyOf(layout)]),
);
