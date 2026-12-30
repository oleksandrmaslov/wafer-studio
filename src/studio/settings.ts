// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useRef, useState } from "react";
import { detectLanguage, detectSystem, type Computer } from "./model/computer";
import type { ProfileNames } from "./model/view";

function readStored<T>(name: string): T | undefined {
  try {
    const raw = localStorage.getItem(name);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function writeStored(name: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem(name);
    else localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Storage is a convenience. Without it the choice lasts for this visit.
  }
}

/** The computer in front of the keyboard: detected once, changeable any time. */
export function useComputer(): [Computer, (next: Partial<Computer>) => void] {
  const [computer, setComputer] = useState<Computer>(() => ({
    system: detectSystem(),
    language: "us",
    ...readStored<Partial<Computer>>("wafer.computer"),
  }));

  useEffect(() => {
    if (readStored<Partial<Computer>>("wafer.computer")?.language) return;
    let current = true;
    void detectLanguage().then((language) => {
      if (current) setComputer((before) => ({ ...before, language }));
    });
    return () => {
      current = false;
    };
  }, []);

  const change = useCallback((next: Partial<Computer>) => {
    setComputer((before) => {
      const after = { ...before, ...next };
      writeStored("wafer.computer", after);
      return after;
    });
  }, []);
  return [computer, change];
}

/** Names for Bluetooth profiles. A keyboard only knows them as numbers. */
export function useProfiles(
  serial: string | undefined,
): [ProfileNames, (index: number, name: string) => void] {
  const [names, setNames] = useState<ProfileNames>({});
  const slot = serial && `wafer.computers.${serial}`;
  useEffect(() => {
    setNames((slot && readStored<ProfileNames>(slot)) || {});
  }, [slot]);
  const rename = useCallback(
    (index: number, name: string) => {
      setNames((before) => {
        const after = { ...before, [index]: name };
        if (slot) writeStored(slot, after);
        return after;
      });
    },
    [slot],
  );
  return [names, rename];
}

export type Light = "auto" | "light" | "dark";

export function useRoom(): [Light, (light: Light) => void] {
  const [room, setRoom] = useState<Light>(
    () => readStored<Light>("wafer.room") ?? "auto",
  );
  const chosen = useRef(room !== "auto");
  useEffect(() => {
    // Until somebody chooses, the page around Studio may set the theme.
    if (!chosen.current) return;
    const root = document.documentElement;
    if (room === "auto") delete root.dataset.theme;
    else root.dataset.theme = room;
  }, [room]);
  return [
    room,
    useCallback((next: Light) => {
      chosen.current = true;
      writeStored("wafer.room", next === "auto" ? undefined : next);
      setRoom(next);
    }, []),
  ];
}
