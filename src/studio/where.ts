// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/** Where the real one is. */
export const SITE = "https://oleksandrmaslov.github.io/wafer-studio/";

/**
 * Shown inside another page, as a preview. That page decides what this one may
 * reach: usually no cable, no Bluetooth and no GitHub.
 */
export const isPreview =
  typeof window !== "undefined" && window.self !== window.top;

/** Whether the page around this one lets it use a cable or Bluetooth. */
export function mayUse(what: "serial" | "bluetooth"): boolean {
  const { featurePolicy } = document as Document & {
    featurePolicy?: { allowsFeature: (name: string) => boolean };
  };
  // Browsers without this say no when it comes to it.
  return !isPreview || (featurePolicy?.allowsFeature(what) ?? true);
}
