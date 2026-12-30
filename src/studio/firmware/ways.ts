// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * What Save is enough for, and what needs a new firmware.
 *
 * ZMK Studio's protocol has 18 questions, and those that change something change
 * keys and layers. Everything else in ZMK is a constant in the firmware
 * (`static const struct` in app/src/combo.c, behavior_macro.c and so on), so it
 * comes with the .keymap or not at all. protocol/README.md has the whole list.
 */

export const atOnce = (room: number): string[] => [
  "What a key does",
  "What it does when held",
  "Names and order of layers",
  ...(room > 0 ? [`${room} new ${room === 1 ? "layer" : "layers"}`] : []),
  "Going back to an earlier version",
];

export const WITH_FIRMWARE: readonly string[] = [
  "Combos",
  "Macros",
  "Tap dances",
  "Keys that change with Shift",
  "How long a hold takes",
  "Layers that open together",
  "Room for more layers",
  "Knobs, trackballs, displays, lights and sleep",
];
