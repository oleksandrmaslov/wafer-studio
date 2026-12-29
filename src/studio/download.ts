// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

export function download(
  name: string,
  content: Blob | string,
  type = "text/plain",
) {
  const blob =
    typeof content === "string" ? new Blob([content], { type }) : content;
  void saveInPage(name, blob).then((isDone) => {
    if (!isDone) saveByLink(name, blob);
  });
}

/** A page on claude.ai may not save by itself, it has to ask the page around it. */
async function saveInPage(filename: string, data: Blob): Promise<boolean> {
  const { claude } = window as Window & {
    claude?: { use?: (name: string) => Promise<unknown> };
  };
  if (!claude?.use) return false;
  const downloads = (await claude.use("downloads").catch(() => null)) as {
    save: (file: { filename: string; data: Blob }) => Promise<unknown>;
  } | null;
  if (!downloads) return false;
  // Saying no in the question of the page is an answer, not a failure.
  await downloads.save({ filename, data }).catch(() => undefined);
  return true;
}

function saveByLink(name: string, blob: Blob) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** "WAFER Alpha" becomes wafer_alpha, the way ZMK names its files. */
export const fileName = (device = "keyboard") =>
  device.toLocaleLowerCase().replace(/[^a-z0-9]+/g, "_");
