// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useMemo } from "react";
import type { OpenerContext } from "../model/openers";
import { layerPurposes, type Purpose } from "../model/purposes";
import { layerName } from "../model/view";
import type { StudioModel } from "../useStudio";

/** The page of the complete set, among the ids of the single layers. */
export const SET = "set";

export const usePurposes = ({
  catalog,
  computer,
  editor: { layout },
  keymap,
  profiles,
  reading,
}: StudioModel): Purpose[] =>
  useMemo(
    () =>
      keymap && layout
        ? layerPurposes({
            catalog,
            computer,
            keymap,
            layout,
            profiles,
            reading,
          })
        : [],
    [catalog, computer, keymap, layout, profiles, reading],
  );

export const useOpenerContext = ({
  catalog,
  computer,
  editor: { layout },
  layers,
  reading,
}: StudioModel): OpenerContext | undefined =>
  useMemo(
    () =>
      layout && {
        catalog,
        computer,
        layout,
        names: layers.map(({ id }) => layerName(layers, id)),
        reading,
      },
    [catalog, computer, layers, layout, reading],
  );
