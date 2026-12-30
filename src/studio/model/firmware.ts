// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorBindingParametersSet,
  GetBehaviorDetailsResponse,
} from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import type { BehaviorBinding } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  HID_CONSUMER_USAGE_PAGE,
  HID_KEYBOARD_USAGE_PAGE,
} from "../../behaviors/actionCatalog";
import { normalizeName } from "../../behaviors/behaviorKinds";
import { legendForUsage } from "./computer";

/*
 * What ZMK takes from Studio, and what it does not.
 *
 * A firmware can do more than Studio may set. Everything here follows
 * zmk_behavior_validate_binding() in app/src/behavior.c, which looks at every
 * binding before it is accepted. The demo keyboards use the same rules.
 */

/** HID_USAGE_KEY_KEYPAD_EQUAL: the last plain key without the extended report. */
export const LAST_PLAIN_KEY = 0x67;
/** The first key behind it, F13. */
export const FIRST_EXTENDED_KEY = 0x68;
/** HID_USAGE_KEY_KEYBOARD_LANG8: the last one with it. */
export const LAST_EXTENDED_KEY = 0x97;
const FIRST_MODIFIER = 0xe0;
const LAST_MODIFIER = 0xe7;

/**
 * Drivers that never tell ZMK what they take, so ZMK refuses everything for
 * them, even what is on the key already. Studio only sees an empty list, the
 * same as for a behavior that takes no value, so the name has to decide.
 */
const CLOSED =
  /^(ext(ernal )? ?power|mouse move|mouse scroll|enc key press|inc dec (kp|cp))$/;

export function isClosed({
  displayName,
  metadata,
}: Pick<GetBehaviorDetailsResponse, "displayName" | "metadata">): boolean {
  return metadata.length === 0 && CLOSED.test(normalizeName(displayName));
}

/** Made for turning a knob. On a key it does nothing. */
export function isForKnobs(displayName: string): boolean {
  return /^(enc key press|inc dec (kp|cp)|sensor rotate.*)$/.test(
    normalizeName(displayName),
  );
}

/**
 * The last plain key a firmware accepts, from what it says about itself.
 *
 * A keyboard with the default report claims 0xFF, but the check knows only the
 * two limits of the other report (ZMK_HID_KEYBOARD_NKRO_MAX_USAGE in hid.h).
 */
export function lastKeyFor(keyboardMax: number): number {
  return keyboardMax < FIRST_MODIFIER ? keyboardMax : LAST_PLAIN_KEY;
}

export interface Limits {
  /** ZMK compares a layer with the number of keys. That is a slip, not ours. */
  keyCount: number;
  /** The last plain key it accepts. Undefined: it has to be asked. */
  lastKey?: number;
}

export type Reason = "missing" | "closed" | "usage" | "value";

/** Why the firmware will not take this binding. Undefined when it will. */
export function reasonAgainst(
  binding: BehaviorBinding,
  behavior: GetBehaviorDetailsResponse | undefined,
  limits: Limits,
): Reason | undefined {
  if (!behavior) return "missing";
  if (isClosed(behavior)) return "closed";
  const { param1, param2 } = binding;
  if (behavior.metadata.length === 0) {
    return param1 === 0 && param2 === 0 ? undefined : "closed";
  }
  let reason: Reason = "value";
  for (const set of behavior.metadata) {
    const first = fits(param1, set.param1, limits);
    const second = fits(param2, set.param2, limits);
    if (first === true && second === true) return undefined;
    if (first !== false && second !== false) reason = "usage";
  }
  return reason;
}

/** "usage" when it is the right kind of value, only not one it accepts. */
function fits(
  value: number,
  slot: BehaviorBindingParametersSet["param1"],
  limits: Limits,
): boolean | "usage" {
  if (slot.length === 0) return value === 0;
  let isUsage = false;
  for (const entry of slot) {
    if (entry.nil !== undefined) {
      if (value === 0) return true;
    } else if (entry.constant !== undefined) {
      if (value === entry.constant) return true;
    } else if (entry.range) {
      if (value >= entry.range.min && value <= entry.range.max) return true;
    } else if (entry.layerId !== undefined) {
      if (value >= 0 && value < limits.keyCount) return true;
    } else if (entry.hidUsage) {
      if (takesUsage(value, entry.hidUsage.consumerMax, limits.lastKey)) {
        return true;
      }
      isUsage = value !== 0;
    }
  }
  return isUsage ? "usage" : false;
}

function takesUsage(usage: number, consumerMax: number, lastKey?: number) {
  const { page, id } = partsOf(usage);
  if (page === HID_CONSUMER_USAGE_PAGE) return id <= consumerMax;
  if (page !== HID_KEYBOARD_USAGE_PAGE || id === 0) return false;
  return (
    lastKey === undefined ||
    id <= lastKey ||
    (id >= FIRST_MODIFIER && id <= LAST_MODIFIER)
  );
}

/** Without the modifiers in the highest byte. */
const partsOf = (usage: number) => ({
  page: (usage >>> 16) & 0xff,
  id: usage & 0xffff,
});

// ---- In words -----------------------------------------------------------------

export interface Refusal {
  binding: BehaviorBinding;
  reason: Reason;
}

const NKRO = "CONFIG_ZMK_HID_REPORT_TYPE_NKRO=y";
const EXTENDED = "CONFIG_ZMK_HID_KEYBOARD_NKRO_EXTENDED_REPORT=y";
const ALL_MEDIA = "CONFIG_ZMK_HID_CONSUMER_REPORT_USAGES_FULL=y";

const list = (names: string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * What to say when the keyboard will not take something: the reason and the way
 * out. The settings are from app/Kconfig in ZMK.
 */
export function explainRefusals(
  refusals: readonly Refusal[],
  behaviors: Readonly<Record<number, GetBehaviorDetailsResponse>>,
  nameOf: (displayName: string) => string,
  /** For an undo: what still has the old value, if Studio cannot set it. */
  kept?: "keyboard" | "firmware",
): string {
  const [first] = refusals;
  if (!first) return "";
  const same = refusals.filter(({ reason, binding }) =>
    first.reason === "closed" || first.reason === "value"
      ? reason === first.reason &&
        binding.behaviorId === first.binding.behaviorId
      : reason === first.reason,
  );
  const others = refusals.length - same.length;
  const behavior = behaviors[first.binding.behaviorId];
  const name = behavior ? nameOf(behavior.displayName) : "This";
  const rest =
    others === 0
      ? ""
      : others === 1
        ? " One more key stays as it is, too."
        : ` ${others} more keys stay as they are, too.`;
  const it = same.length === 1 ? "it" : "them";
  const back =
    kept === "keyboard"
      ? ` Until you save, “Put everything back” brings ${it} back.`
      : kept === "firmware"
        ? ` Only a reset of the keyboard brings ${it} back, together with all of its own keymap.`
        : "";

  if (first.reason === "closed") {
    return `ZMK does not let an app set ${name}, only the keymap file.${back}${rest}`;
  }
  if (first.reason === "missing") {
    return kept
      ? `What was on this key is not in this firmware, so it can't be undone.${rest}`
      : `This firmware does not have that. It has to be built with it first.${rest}`;
  }
  if (first.reason === "value") {
    return `The keyboard does not take this value for ${name}.${rest}`;
  }
  const usages = [
    ...new Set(same.flatMap((entry) => refusedUsages(entry, behaviors))),
  ];
  const names = list(
    usages
      .slice(0, 4)
      .map(
        (usage) =>
          legendForUsage(usage, { system: "windows", language: "us" }).name,
      ),
  );
  const { page, id } = partsOf(usages[0] ?? 0);
  const canExtend =
    page === HID_KEYBOARD_USAGE_PAGE &&
    id >= FIRST_EXTENDED_KEY &&
    id <= LAST_EXTENDED_KEY;
  if (canExtend) {
    const max = keyboardMaxOf(behavior);
    const lines = max === LAST_PLAIN_KEY ? EXTENDED : `${NKRO} and ${EXTENDED}`;
    return `The keyboard does not take ${names}. It will, once its .conf file has ${lines} and it is built again, but then it no longer types on Android.${back}${rest}`;
  }
  if (page === HID_CONSUMER_USAGE_PAGE) {
    return `The keyboard does not take ${names}. It will, once its .conf file has ${ALL_MEDIA} and it is built again.${back}${rest}`;
  }
  return `ZMK does not let an app set ${names}, only the keymap file.${back}${rest}`;
}

function keyboardMaxOf(behavior: GetBehaviorDetailsResponse | undefined) {
  return behavior?.metadata
    .flatMap(({ param1, param2 }) => [...param1, ...param2])
    .find(({ hidUsage }) => hidUsage)?.hidUsage?.keyboardMax;
}

/** The one of its two values that is the problem. */
function refusedUsages(
  { binding }: Refusal,
  behaviors: Readonly<Record<number, GetBehaviorDetailsResponse>>,
): number[] {
  const slots = behaviors[binding.behaviorId]?.metadata[0];
  return (["param1", "param2"] as const).flatMap((slot) => {
    const hid = slots?.[slot].find(({ hidUsage }) => hidUsage)?.hidUsage;
    return hid && !takesUsage(binding[slot], hid.consumerMax, LAST_PLAIN_KEY)
      ? [binding[slot]]
      : [];
  });
}
