// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import { normalizeName } from "../../behaviors/behaviorKinds";
import type { GestureKind } from "../workshop/gestures";
import { isClosed, isForKnobs } from "./firmware";
import type { Catalog, Intent, LayerMode, PressMode } from "./intent";

/**
 * What a key can do, in the order ZMK thinks and in the words of a person.
 *
 * In ZMK a key is one behavior and up to two values. A firmware tells Studio
 * which behaviors it has and which values they take, and nothing here is tied
 * to one keyboard. The behaviors are sorted into families, so that all of them
 * are one click away, and each says how it works, with a picture. Whatever a
 * person has written for their own firmware shows up under "Yours".
 */
export type FamilyId =
  | "type"
  | "layer"
  | "mouse"
  | "connect"
  | "light"
  | "system"
  | "yours";

export type WayKind = "press" | "hold-tap" | "layer" | "single";

export interface Way {
  id: string;
  kind: WayKind;
  label: string;
  text: string;
  gesture: GestureKind;
  /** The name in a .keymap file, for people who know it. */
  ref: string;
  /** Undefined when this firmware does not have it. */
  behaviorId?: number;
  mode?: LayerMode | PressMode;
}

export interface Need {
  text: string;
  /** What to add, and where. */
  file?: string;
  lines: string[];
}

export interface Family {
  id: FamilyId;
  label: string;
  title: string;
  ways: Way[];
  /** Behaviors whose values are shown one by one. */
  behaviorIds: number[];
  /** Why there is nothing here, and what would change it. */
  need?: Need;
  /** In the firmware, but the firmware does not let Studio set it. */
  closed: string[];
}

const byName = (catalog: Catalog, test: RegExp) =>
  Object.values(catalog.behaviors).filter(({ displayName }) =>
    test.test(normalizeName(displayName)),
  );

const canBeSet = (behavior: GetBehaviorDetailsResponse) => !isClosed(behavior);

export function familiesOf(catalog: Catalog): Family[] {
  const one = (test: RegExp) => byName(catalog, test)[0]?.id;
  const press = (
    mode: PressMode,
    behaviorId: number | undefined,
    rest: Pick<Way, "label" | "text" | "gesture" | "ref">,
  ): Way => ({ id: `press:${mode}`, kind: "press", mode, behaviorId, ...rest });
  const layer = (
    mode: LayerMode,
    rest: Pick<Way, "label" | "text" | "gesture" | "ref">,
  ): Way => ({
    id: `layer:${mode}`,
    kind: "layer",
    mode,
    behaviorId: catalog.layer[mode],
    ...rest,
  });
  const single = (
    id: string,
    test: RegExp,
    rest: Pick<Way, "label" | "text" | "gesture" | "ref">,
  ): Way => ({ id, kind: "single", behaviorId: one(test), ...rest });

  const holdTap: Way = {
    id: "hold-tap",
    kind: "hold-tap",
    label: "Tap and hold",
    text: "One thing when you tap it, another while you hold it.",
    gesture: "tap-hold",
    ref: "&mt, &lt",
    behaviorId: catalog.modTaps[0] ?? catalog.layerTaps[0],
  };

  const pick = (test: RegExp) => byName(catalog, test);
  const mouse = pick(/^mouse /);
  const connect = [catalog.bluetooth, catalog.output].filter(
    (id): id is number => id !== undefined,
  );
  const light = pick(/underglow|backlight|rgb|led/);
  const system = pick(
    /^(soft off|z so off|reset|bootloader|studio unlock|external power|extpower)$/,
  );
  const inType = pick(/^(caps word|key repeat|grave\/escape|grave escape)$/);
  const known = new Set<number>([
    ...connect,
    ...[...mouse, ...light, ...system, ...inType].map(({ id }) => id),
  ]);
  const yours = catalog.others.filter(
    (id) => !known.has(id) && !isForKnobs(catalog.behaviors[id].displayName),
  );
  const open = (list: GetBehaviorDetailsResponse[]) =>
    list.filter(canBeSet).map(({ id }) => id);
  const closed = (list: GetBehaviorDetailsResponse[]) =>
    list.filter(isClosed).map(({ displayName }) => displayName);

  return [
    {
      id: "type",
      label: "Type",
      title: "Type something",
      ways: [
        press("normal", catalog.press, {
          label: "Press",
          text: "It types for as long as you press it.",
          gesture: "tap",
          ref: "&kp",
        }),
        holdTap,
        press("next", catalog.pressNext, {
          label: "Next key",
          text: "Tap Shift, let go, and the next key gets it.",
          gesture: "sticky",
          ref: "&sk",
        }),
        press("lock", catalog.pressLock, {
          label: "Stays down",
          text: "Press once and it stays down, press again and it lets go.",
          gesture: "toggle",
          ref: "&kt",
        }),
        single("caps", /^caps word$/, {
          label: "Caps word",
          text: "Capitals until the word is over. Then it stops by itself.",
          gesture: "word",
          ref: "&caps_word",
        }),
        single("repeat", /^key repeat$/, {
          label: "Repeat",
          text: "Whatever you typed last, once more.",
          gesture: "repeat",
          ref: "&key_repeat",
        }),
        single("gresc", /^grave[ /]escape$/, {
          label: "Esc or `",
          text: "Esc, and ` when you hold Shift or the system key.",
          gesture: "morph",
          ref: "&gresc",
        }),
      ],
      behaviorIds: [],
      closed: [],
    },
    {
      id: "layer",
      label: "Layer",
      title: "Open a layer",
      ways: [
        layer("hold", {
          label: "While held",
          text: "Open for as long as you hold the key.",
          gesture: "hold",
          ref: "&mo",
        }),
        {
          ...holdTap,
          text: "A tap types something, a hold opens it.",
          ref: "&lt",
        },
        layer("next", {
          label: "Next key",
          text: "Open for one key, then you are back.",
          gesture: "sticky",
          ref: "&sl",
        }),
        layer("toggle", {
          label: "On and off",
          text: "One press opens it, the next one closes it.",
          gesture: "toggle",
          ref: "&tog",
        }),
        layer("switch", {
          label: "Go there",
          text: "Leaves the others. Needs a key back.",
          gesture: "stay",
          ref: "&to",
        }),
      ],
      behaviorIds: [],
      closed: [],
    },
    {
      id: "mouse",
      label: "Mouse",
      title: "Click and scroll",
      ways: [],
      behaviorIds: open(mouse),
      closed: closed(mouse),
      need:
        open(mouse).length > 0
          ? undefined
          : {
              text: "This firmware has no mouse keys. One line switches them on.",
              file: "your .conf file",
              lines: ["CONFIG_ZMK_POINTING=y"],
            },
    },
    {
      id: "connect",
      label: "Connect",
      title: "Change the computer",
      ways: [],
      behaviorIds: connect,
      closed: [],
      need:
        connect.length > 0
          ? undefined
          : {
              text: "This keyboard has no Bluetooth, so there is nothing to switch.",
              lines: [],
            },
    },
    {
      id: "light",
      label: "Light",
      title: "Lights",
      ways: [],
      behaviorIds: open(light),
      closed: [],
      need:
        light.length > 0
          ? undefined
          : {
              text: "No lights in this firmware. If your keyboard has some, one of these lines switches them on.",
              file: "your .conf file",
              lines: ["CONFIG_ZMK_RGB_UNDERGLOW=y", "CONFIG_ZMK_BACKLIGHT=y"],
            },
    },
    {
      id: "system",
      label: "System",
      title: "The keyboard itself",
      ways: [],
      behaviorIds: open(system),
      closed: closed(system),
    },
    {
      id: "yours",
      label: "Yours",
      title: "Made for this keyboard",
      ways: [],
      behaviorIds: yours,
      closed: [],
      need:
        yours.length > 0
          ? undefined
          : {
              text: "Macros, tap dances and everything else you build yourself appear here once they are in your firmware.",
              lines: [],
            },
    },
  ];
}

/** Where a key is at home, so that the panel opens on what it does now. */
export function familyOf(intent: Intent, families: Family[]): FamilyId {
  if (intent.kind === "layer") return "layer";
  if (intent.kind === "action") {
    const { behaviorId } = intent;
    return (
      families.find(
        (family) =>
          family.behaviorIds.includes(behaviorId) ||
          family.ways.some((way) => way.behaviorId === behaviorId),
      )?.id ?? "yours"
    );
  }
  return "type";
}

export function wayOf(intent: Intent): string | undefined {
  switch (intent.kind) {
    case "press":
      return `press:${intent.mode}`;
    case "hold-tap":
      return "hold-tap";
    case "layer":
      return `layer:${intent.mode}`;
    default:
      return undefined;
  }
}
