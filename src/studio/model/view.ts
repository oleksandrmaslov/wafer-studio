// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import type {
  BehaviorBinding,
  Keymap,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { normalizeName } from "../../behaviors/behaviorKinds";
import { legendForUsage, type Computer } from "./computer";
import {
  readIntent,
  type Catalog,
  type Hold,
  type Intent,
  type LayerMode,
} from "./intent";

export type ProfileNames = Readonly<Record<number, string>>;

export interface ViewContext {
  catalog: Catalog;
  computer: Computer;
  layers: Keymap["layers"];
  profiles: ProfileNames;
}

export interface KeyView {
  kind: Intent["kind"];
  /** The large legend. */
  main: string;
  /** The second thing it does, or what it belongs to. */
  sub?: string;
  /** Pressed in another way than usual: a small picture in the corner. */
  way?: LayerMode;
  /** The same in words, where there is no room for pictures. */
  how?: string;
  /** Characters are set large, words small. */
  char: boolean;
  /** The key in one sentence, for lists, tooltips and screen readers. */
  title: string;
}

export function layerName(layers: Keymap["layers"], layerId: number): string {
  const index = layers.findIndex(({ id }) => id === layerId);
  if (index < 0) return `Layer ${layerId}`;
  return layers[index].name || `Layer ${index + 1}`;
}

const MOUSE: Readonly<Record<string, string>> = {
  MB1: "Left click",
  MB2: "Right click",
  MB3: "Middle click",
  MB4: "Back",
  MB5: "Forward",
};

/** Nodes of ZMK itself that never got a display name, or got a short one. */
const NODES: Readonly<Record<string, string>> = {
  z_so_off: "Soft off",
  mouse_move: "Mouse move",
  mouse_scroll: "Mouse scroll",
  enc_key_press: "Knob",
  hold_tap: "Tap and hold",
  extpower: "External power",
  bcklight: "Backlight",
  rgb_ug: "Underglow",
  sysreset: "Reset",
  bootload: "Bootloader",
  homerow_mods: "Home row mods",
};
const CAPITALS = /\b(bt|ble|usb|rgb|led|os|pc|ui)\b/g;

/** Without a display name, ZMK sends the name of the node: `tap_dance_0`. */
export function readable(name: string): string {
  if (NODES[name]) return NODES[name];
  // Only names that nobody wrote for people: `caps_word`, `bt-0`, `hrm`.
  if (!/^[a-z0-9_-]+$/.test(name)) return name;
  const text = name
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(CAPITALS, (word) => word.toLocaleUpperCase());
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

/** Short forms for behaviors whose own name does not fit on a key. */
const SHORT: Readonly<Record<string, string>> = {
  "studio unlock": "Unlock",
  bootloader: "Boot",
  "caps word": "Caps word",
  "key repeat": "Repeat",
  "soft off": "Off",
  "grave/escape": "` Esc",
};

function paramName(
  behaviorId: number,
  param1: number,
  catalog: Catalog,
): string | undefined {
  return catalog.behaviors[behaviorId]?.metadata
    .flatMap((set) => set.param1)
    .find((value) => value.constant === param1)?.name;
}

/**
 * How many computers the keyboard can keep apart.
 *
 * ZMK reports the range 0 to ZMK_BLE_PROFILE_COUNT, and its end counts: with
 * the usual five profiles that is 0 to 5, six values. The slip is in
 * prof_index_param2_values in app/src/behaviors/behavior_bt.c, which should
 * stop one earlier. zmk_ble_prof_select() in app/src/ble.c turns the sixth one
 * down, and the key then does nothing. So the end of the range is the number.
 */
export function profileCount(catalog: Catalog): number {
  const range = catalog.behaviors[catalog.bluetooth ?? -1]?.metadata
    .flatMap(({ param2 }) => param2)
    .find((value) => value.range)?.range;
  return range ? Math.max(0, range.max - range.min) : 0;
}

export function profileName(index: number, names: ProfileNames): string {
  return names[index]?.trim() || `Computer ${index + 1}`;
}

export function holdName(hold: Hold, context: ViewContext): string {
  return hold.kind === "layer"
    ? layerName(context.layers, hold.layerId)
    : legendForUsage(hold.usage, context.computer).name;
}

export function viewIntent(intent: Intent, context: ViewContext): KeyView {
  const { catalog, computer, layers, profiles } = context;
  switch (intent.kind) {
    case "through":
      return { kind: "through", main: "", char: false, title: "See-through" };
    case "none":
      return { kind: "none", main: "", char: false, title: "Does nothing" };
    case "press": {
      const legend = legendForUsage(intent.usage, computer);
      const how =
        intent.mode === "next"
          ? "next key"
          : intent.mode === "lock"
            ? "stays on"
            : undefined;
      return {
        kind: "press",
        main: legend.text,
        char: legend.char,
        ...(how && { how, way: intent.mode === "next" ? "next" : "toggle" }),
        title: how ? `${legend.name}, ${how}` : legend.name,
      };
    }
    case "hold-tap": {
      const tap = legendForUsage(intent.tap, computer);
      const sub =
        intent.hold.kind === "layer"
          ? layerName(layers, intent.hold.layerId)
          : legendForUsage(intent.hold.usage, computer).text;
      return {
        kind: "hold-tap",
        main: tap.text,
        char: tap.char,
        sub,
        title: `${tap.name}, hold for ${holdName(intent.hold, context)}`,
      };
    }
    case "layer": {
      const name = layerName(layers, intent.layerId);
      const how = {
        hold: "hold",
        toggle: "on, off",
        next: "next key",
        switch: "go to",
      }[intent.mode];
      const sentence = {
        hold: `Hold for ${name}`,
        toggle: `Turn ${name} on or off`,
        next: `${name} for the next key`,
        switch: `Go to ${name}`,
      }[intent.mode];
      return {
        kind: "layer",
        main: name,
        how,
        way: intent.mode,
        char: false,
        title: sentence,
      };
    }
    case "action":
      return viewAction(intent);
  }

  function viewAction(action: Extract<Intent, { kind: "action" }>): KeyView {
    const behavior = catalog.behaviors[action.behaviorId];
    const base = { kind: "action" as const, char: false };
    if (!behavior) {
      // Zero is a key that never got anything. 65535 (0xFFFF) is one that got
      // something the firmware was then built without, for example its lights.
      return action.behaviorId === 0
        ? { kind: "none", main: "", char: false, title: "Empty" }
        : { ...base, main: "?", title: "Not in this firmware" };
    }
    const closed = viewClosed(behavior, action.param1);
    if (closed) return { ...base, ...closed };
    const param = paramName(action.behaviorId, action.param1, catalog);
    if (action.behaviorId === catalog.bluetooth) {
      if (/^select/i.test(param ?? "")) {
        const name = profileName(action.param2, profiles);
        return {
          ...base,
          main: profiles[action.param2]?.trim() || `BT ${action.param2 + 1}`,
          title: `Type on ${name}`,
        };
      }
      const text = (param ?? "Bluetooth").replace(
        / (selected )?profiles?$/i,
        "",
      );
      return {
        ...base,
        main: text,
        sub: "Bluetooth",
        title: `Bluetooth: ${param}`,
      };
    }
    if (param) {
      const main = MOUSE[param] ?? param;
      return {
        ...base,
        main,
        sub: MOUSE[param] ? undefined : readable(behavior.displayName),
        title: MOUSE[param] ?? `${readable(behavior.displayName)}: ${param}`,
      };
    }
    const name = readable(behavior.displayName);
    return { ...base, main: SHORT[normalizeName(name)] ?? name, title: name };
  }
}

const upper = (value: number) => (value << 0) >> 16;
const lower = (value: number) => (value << 16) >> 16;

/**
 * Behaviors with a value that ZMK does not explain. It is on the key and it
 * works, only Studio cannot set it. The numbers are from ext_power.h and
 * pointing.h in ZMK.
 */
function viewClosed(
  behavior: GetBehaviorDetailsResponse,
  value: number,
): Pick<KeyView, "main" | "sub" | "title"> | undefined {
  if (behavior.metadata.length > 0) return undefined;
  const name = readable(behavior.displayName).toLocaleLowerCase();
  if (name === "external power") {
    const what = ["off", "on", "on, off"][value];
    return {
      main: "Power",
      sub: what,
      title: `External power${what ? `: ${what === "on, off" ? "on or off" : what}` : ""}`,
    };
  }
  if (name !== "mouse move" && name !== "mouse scroll") return undefined;
  const isScroll = name === "mouse scroll";
  const [sideways, along] = [upper(value), lower(value)];
  // The wheel counts up as more, the pointer as less.
  const up = isScroll ? along > 0 : along < 0;
  const where = [
    along === 0 ? "" : up ? "up" : "down",
    sideways === 0 ? "" : sideways < 0 ? "left" : "right",
  ]
    .filter(Boolean)
    .join(" and ");
  return {
    main: isScroll ? "Scroll" : "Mouse",
    sub: where || undefined,
    title: `${isScroll ? "Scroll" : "Move the mouse"} ${where}`.trim(),
  };
}

export function viewBinding(
  binding: BehaviorBinding | undefined,
  context: ViewContext,
): KeyView {
  if (!binding) {
    return { kind: "none", main: "", char: false, title: "No key here" };
  }
  return viewIntent(readIntent(binding, context.catalog), context);
}
