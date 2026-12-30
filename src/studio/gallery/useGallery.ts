// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect } from "react";
import type { Opened } from "../../layouts";
import type { Assistant } from "../assistant/useAssistant";
import type { StudioModel } from "../useStudio";
import { writeAddress } from "./address";
import type { Plan } from "./useAdapt";

/** The way from the gallery to a keyboard. */
export function useGallery(studio: StudioModel, assistant: Assistant) {
  const { gallery, openLayoutOf, setGallery, setLayerIndex, setSaid } = studio;
  const { accept } = assistant;

  useEffect(() => writeAddress(gallery), [gallery]);

  /** As a demo keyboard. */
  const onUse = useCallback(
    (opened: Opened) => {
      setGallery(undefined);
      openLayoutOf(opened);
    },
    [openLayoutOf, setGallery],
  );
  /** It was seen on the own keys already, so it goes there at once. */
  const onTake = useCallback(
    ({ open, ...what }: Plan) => {
      setGallery(undefined);
      void accept(what).then((problem) => {
        if (problem) setSaid(problem);
        else setLayerIndex(open);
      });
    },
    [accept, setGallery, setLayerIndex, setSaid],
  );
  return { onTake, onUse };
}
