// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/** `?layouts` opens the gallery, `?layouts=name` somebody's layout. */
const NAME = "layouts";
export function readAddress(): { by?: string } | undefined {
  const by = new URLSearchParams(window.location.search).get(NAME);
  return by === null ? undefined : { by: by || undefined };
}
export function writeAddress(gallery: { by?: string } | undefined) {
  const url = new URL(window.location.href);
  if (gallery) url.searchParams.set(NAME, gallery.by ?? "");
  else url.searchParams.delete(NAME);
  try {
    window.history.replaceState(null, "", url);
  } catch {
    // A page inside another one may not have an address of its own.
  }
}
