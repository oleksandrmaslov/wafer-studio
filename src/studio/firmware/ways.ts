// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * The two ways onto a keyboard, and what goes which way.
 *
 * ZMK Studio's protocol has 18 questions, and those that change something change
 * keys and layers. Everything else in ZMK is a constant in the firmware
 * (`static const struct` in app/src/combo.c, behavior_macro.c and so on), so it
 * comes with the .keymap or not at all. protocol/README.md has the whole list.
 */

export interface Way {
  title: string;
  say: string;
}

export const atOnce = (room: number): Way[] => [
  {
    title: "What a key does",
    say: "Letters, shortcuts, media, Bluetooth, mouse buttons: all that this firmware has.",
  },
  {
    title: "Holds",
    say: "Shift on F, a layer on Space. How long a hold takes is up to the firmware.",
  },
  {
    title: "Layers",
    say:
      room > 0
        ? `Their names, their order, and ${room} new ${room === 1 ? "one" : "ones"}.`
        : "Their names and their order. New ones need room in the firmware.",
  },
  {
    title: "Going back",
    say: "To what was saved, or to the keymap of the firmware.",
  },
];

export const WITH_FIRMWARE: readonly Way[] = [
  { title: "Combos", say: "Two keys together are a third." },
  { title: "Macros", say: "One key types a text or several steps." },
  { title: "Tap dances", say: "Once this, twice that." },
  {
    title: "Keys that change with Shift",
    say: "Backspace, and with Shift it is Delete.",
  },
  {
    title: "Timing",
    say: "When a tap becomes a hold, and home row holds that do not get in the way.",
  },
  { title: "Layers that open together", say: "Lower and Raise give a third." },
  { title: "Room for layers", say: "Once built, you add them here at once." },
  {
    title: "Knobs, trackballs, displays, lights, sleep",
    say: "And every other line that ZMK knows.",
  },
];
