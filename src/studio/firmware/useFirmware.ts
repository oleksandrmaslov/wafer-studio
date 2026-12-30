// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useMemo, useState } from "react";
import type { Connection } from "../useConnection";
import {
  findDts,
  type Carried,
  type DtsLink,
  type Kind,
  type LiveLayers,
} from "./dts";
import { readTree, type Tree } from "./found";

export interface Firmware {
  /**
   * asking   not known yet
   * silent   ZMK as it is: it tells its keys and layers, and nothing else
   * telling  it carries its own files, and here they are
   */
  state: "asking" | "silent" | "telling";
  files: Partial<Record<Kind, Carried>>;
  tree?: Tree;
  /** What happens on the keyboard right now. Only when it can say so. */
  live?: LiveLayers;
}

const NOTHING: Firmware = { state: "asking", files: {} };
const slot = (serial: string) => `wafer.firmware.${serial}`;

/** Read once. After that the number of the text is enough to know it is it. */
function remembered(serial: string): Carried[] {
  try {
    const raw = localStorage.getItem(slot(serial));
    return raw ? (JSON.parse(raw) as Carried[]) : [];
  } catch {
    return [];
  }
}

async function readAll(link: DtsLink, serial: string) {
  const known = remembered(serial);
  const files: Firmware["files"] = {};
  for (const [index, { crc32, kind }] of link.documents.entries()) {
    files[kind] =
      known.find((file) => file.kind === kind && file.crc32 === crc32) ??
      (await link.read(index));
  }
  try {
    localStorage.setItem(slot(serial), JSON.stringify(Object.values(files)));
  } catch {
    // Then it is read again next time.
  }
  return files;
}

/** What the firmware says about itself, if it is one that does. */
export function useFirmware(
  { conn, device, onCustom }: Connection,
  /** Unlocked, and the keymap is there. The keyboard answers one at a time. */
  isReady: boolean,
): Firmware {
  const [firmware, setFirmware] = useState(NOTHING);
  const [live, setLive] = useState<LiveLayers>();
  const serial = device?.serial;

  useEffect(() => {
    if (!conn || !serial || !isReady) return undefined;
    let isGone = false;
    let link: DtsLink | undefined;
    const stop = onCustom((message) => {
      const layers = link?.layersIn(message);
      if (layers) setLive(layers);
    });
    const start = async () => {
      link = await findDts(conn);
      if (isGone) return;
      if (!link) return setFirmware({ state: "silent", files: {} });
      const files = await readAll(link, serial);
      if (isGone) return;
      setFirmware({
        state: "telling",
        files,
        tree: files.tree && readTree(files.tree.text),
      });
      if (!link.canWatch) return;
      const layers = await link.watch(true);
      if (!isGone) setLive(layers);
    };
    // Whatever goes wrong here, the keyboard works as every other one does.
    start().catch(() => {
      if (!isGone) setFirmware({ state: "silent", files: {} });
    });
    return () => {
      isGone = true;
      stop();
      setFirmware(NOTHING);
      setLive(undefined);
    };
  }, [conn, isReady, onCustom, serial]);

  return useMemo(() => ({ ...firmware, live }), [firmware, live]);
}
