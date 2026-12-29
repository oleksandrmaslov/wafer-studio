// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { invoke } from "@tauri-apps/api/core";

/** The window of the desktop app opens no second one, so the browser does. */
export function openLinksOutside() {
  document.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest?.("a");
    if (link?.target !== "_blank" || !link.href.startsWith("https:")) return;
    event.preventDefault();
    void invoke("open_link", { address: link.href });
  });
}
