// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState } from "react";
import {
  loadContent,
  openLayout,
  type Layout,
  type Opened,
} from "../../layouts";
import { reasonOf } from "../../layouts/live";

/** Somebody going through the names does not want all of them from GitHub. */
const WAIT_MS = 140;

export interface Loaded {
  layout: Layout;
  opened?: Opened;
  /** Why it is not there. */
  trouble?: string;
}

/** What is on the keys of a layout. It is on GitHub when nobody may copy it. */
export function useContent(layout: Layout | undefined): {
  loaded?: Loaded;
  retry: () => void;
} {
  const [loaded, setLoaded] = useState<Loaded>();
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!layout) return undefined;
    let isHere = true;
    const load = () =>
      loadContent(layout).then(
        (content) =>
          isHere && setLoaded({ layout, opened: openLayout(layout, content) }),
        (error: unknown) =>
          isHere && setLoaded({ layout, trouble: reasonOf(error) }),
      );
    const timer = window.setTimeout(
      () => void load(),
      layout.licence ? 0 : WAIT_MS,
    );
    return () => {
      isHere = false;
      window.clearTimeout(timer);
    };
  }, [layout, round]);
  return {
    loaded: loaded?.layout === layout ? loaded : undefined,
    retry: () => {
      setLoaded(undefined);
      setRound(round + 1);
    },
  };
}
