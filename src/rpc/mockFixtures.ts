// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import type { GetDeviceInfoResponse } from "@zmkfirmware/zmk-studio-ts-client/core";
import type {
  BehaviorBinding,
  Keymap,
  PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";

export interface MockDeviceFixture {
  label: string;
  deviceInfo: GetDeviceInfoResponse;
  behaviors: GetBehaviorDetailsResponse[];
  physicalLayouts: PhysicalLayout[];
  activePhysicalLayoutIndex: number;
  keymap: Keymap;
}

export const WAFER_BEHAVIOR_IDS = {
  keyPress: 10,
  transparent: 11,
  none: 12,
  keyToggle: 101,
  stickyKey: 115,
  graveEscape: 127,
  momentaryLayer: 20,
  toggleLayer: 21,
  toLayer: 223,
  stickyLayer: 239,
  bluetooth: 30,
  outputSelection: 31,
  modTap: 40,
  layerTap: 41,
  mouseClick: 50,
  mouseMove: 503,
  mouseScroll: 509,
  rgbUnderglow: 60,
  backlight: 607,
  externalPower: 70,
  reset: 701,
  bootloader: 709,
  studioUnlock: 733,
  capsWord: 80,
  keyRepeat: 81,
  softOff: 82,
  copyLineMacro: 907,
  bracketTapDance: 919,
} as const;

const KEY_COUNT = 42;
const KEYBOARD_PAGE = 0x07;
const CONSUMER_PAGE = 0x0c;

const hid = (page: number, usage: number) => page * 0x10000 + usage;
const keyboard = (usage: number) => hid(KEYBOARD_PAGE, usage);
const consumer = (usage: number) => hid(CONSUMER_PAGE, usage);

const binding = (
  behaviorId: number,
  param1 = 0,
  param2 = 0,
): BehaviorBinding => ({ behaviorId, param1, param2 });

const keyPress = (usage: number) => binding(WAFER_BEHAVIOR_IDS.keyPress, usage);
const transparent = () => binding(WAFER_BEHAVIOR_IDS.transparent);

function createWaferGeometry(thumbSpread = 0): PhysicalLayout {
  const keys: PhysicalLayout["keys"] = [];
  const columnOffsets = [75, 35, 0, 0, 35, 75];

  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 6; column += 1) {
      keys.push({
        width: 100,
        height: 100,
        x: column * 100,
        y: row * 100 + columnOffsets[column],
        r: -300,
        rx: 600,
        ry: 350,
      });
    }

    for (let column = 0; column < 6; column += 1) {
      keys.push({
        width: 100,
        height: 100,
        x: 800 + column * 100,
        y: row * 100 + columnOffsets[5 - column],
        r: 300,
        rx: 800,
        ry: 350,
      });
    }
  }

  keys.push(
    {
      width: 110,
      height: 100,
      x: 260 - thumbSpread,
      y: 385,
      r: -1200,
      rx: 590,
      ry: 410,
    },
    {
      width: 115,
      height: 100,
      x: 375 - Math.floor(thumbSpread / 2),
      y: 410,
      r: -700,
      rx: 590,
      ry: 410,
    },
    {
      width: 125,
      height: 100,
      x: 495,
      y: 420,
      r: -200,
      rx: 590,
      ry: 410,
    },
    {
      width: 125,
      height: 100,
      x: 680,
      y: 420,
      r: 200,
      rx: 810,
      ry: 410,
    },
    {
      width: 115,
      height: 100,
      x: 810 + Math.floor(thumbSpread / 2),
      y: 410,
      r: 700,
      rx: 810,
      ry: 410,
    },
    {
      width: 110,
      height: 100,
      x: 930 + thumbSpread,
      y: 385,
      r: 1200,
      rx: 810,
      ry: 410,
    },
  );

  if (keys.length !== KEY_COUNT) {
    throw new Error(`Wafer mock geometry must have ${KEY_COUNT} keys`);
  }

  return {
    name: thumbSpread === 0 ? "Wafer Split 42" : "Wafer Split 42 — Wide",
    keys,
  };
}

function createBaseBindings(): BehaviorBinding[] {
  const usageIds = [
    // Top row: Tab Q W E R T | Y U I O P Backspace
    43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 42,
    // Home row: Esc A S D F G | H J K L ; '
    41, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52,
    // Bottom row: Shift Z X C V B | N M , . / Shift
    225, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 229,
  ];

  return [
    ...usageIds.map((usage) => keyPress(keyboard(usage))),
    binding(WAFER_BEHAVIOR_IDS.momentaryLayer, 1),
    binding(WAFER_BEHAVIOR_IDS.modTap, keyboard(224), keyboard(41)),
    keyPress(keyboard(44)),
    keyPress(keyboard(40)),
    binding(WAFER_BEHAVIOR_IDS.layerTap, 2, keyboard(42)),
    binding(WAFER_BEHAVIOR_IDS.bluetooth, 3, 0),
  ];
}

function createNavigationBindings(): BehaviorBinding[] {
  const bindings = Array.from({ length: KEY_COUNT }, transparent);

  const navigationKeys: Record<number, number> = {
    6: 74, // Home
    7: 75, // Page Up
    8: 82, // Up
    9: 78, // Page Down
    10: 77, // End
    18: 80, // Left
    19: 81, // Down
    20: 82, // Up
    21: 79, // Right
    30: 76, // Delete
  };

  for (const [position, usage] of Object.entries(navigationKeys)) {
    bindings[Number(position)] = keyPress(keyboard(usage));
  }

  for (let index = 0; index < 12; index += 1) {
    bindings[index] = keyPress(keyboard(58 + index));
  }

  bindings[36] = binding(WAFER_BEHAVIOR_IDS.toggleLayer, 3);
  bindings[38] = keyPress(keyboard(44));
  bindings[39] = keyPress(keyboard(40));
  return bindings;
}

function createSymbolBindings(): BehaviorBinding[] {
  const bindings = Array.from({ length: KEY_COUNT }, transparent);
  const usageIds = [
    53, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 41, 47, 48, 46, 49, 50, 36,
    37, 38, 39, 45, 46, 225, 47, 48, 51, 52, 53, 54, 55, 56, 45, 46, 229,
  ];

  usageIds.forEach((usage, index) => {
    bindings[index] = keyPress(keyboard(usage));
  });
  bindings[38] = keyPress(keyboard(44));
  bindings[39] = keyPress(keyboard(40));
  bindings[40] = binding(WAFER_BEHAVIOR_IDS.momentaryLayer, 3);
  return bindings;
}

function createMediaBindings(): BehaviorBinding[] {
  const bindings = Array.from({ length: KEY_COUNT }, transparent);

  bindings[6] = keyPress(consumer(0x00b6)); // Previous track
  bindings[7] = keyPress(consumer(0x00cd)); // Play/pause
  bindings[8] = keyPress(consumer(0x00b5)); // Next track
  bindings[18] = keyPress(consumer(0x00e2)); // Mute
  bindings[19] = keyPress(consumer(0x00ea)); // Volume down
  bindings[20] = keyPress(consumer(0x00e9)); // Volume up
  bindings[24] = binding(WAFER_BEHAVIOR_IDS.mouseClick, 1);
  bindings[25] = binding(WAFER_BEHAVIOR_IDS.mouseClick, 2);
  bindings[26] = binding(WAFER_BEHAVIOR_IDS.mouseClick, 4);
  bindings[27] = binding(WAFER_BEHAVIOR_IDS.backlight, 2);
  bindings[28] = binding(WAFER_BEHAVIOR_IDS.copyLineMacro);
  bindings[29] = binding(WAFER_BEHAVIOR_IDS.bracketTapDance);
  bindings[30] = binding(WAFER_BEHAVIOR_IDS.rgbUnderglow, 0);
  bindings[31] = binding(WAFER_BEHAVIOR_IDS.rgbUnderglow, 7);
  bindings[32] = binding(WAFER_BEHAVIOR_IDS.rgbUnderglow, 8);
  bindings[33] = binding(WAFER_BEHAVIOR_IDS.externalPower, 2);
  bindings[34] = binding(WAFER_BEHAVIOR_IDS.graveEscape);
  bindings[35] = binding(WAFER_BEHAVIOR_IDS.outputSelection, 0);
  bindings[36] = binding(WAFER_BEHAVIOR_IDS.bluetooth, 1);
  bindings[37] = binding(WAFER_BEHAVIOR_IDS.bluetooth, 2);
  bindings[38] = binding(WAFER_BEHAVIOR_IDS.stickyKey, keyboard(225));
  bindings[39] = binding(WAFER_BEHAVIOR_IDS.keyToggle, keyboard(57));
  bindings[40] = binding(WAFER_BEHAVIOR_IDS.capsWord);
  bindings[41] = binding(WAFER_BEHAVIOR_IDS.keyRepeat);
  return bindings;
}

function assertBindings(name: string, bindings: BehaviorBinding[]) {
  if (bindings.length !== KEY_COUNT) {
    throw new Error(
      `Wafer mock layer "${name}" has ${bindings.length} bindings; expected ${KEY_COUNT}`,
    );
  }
  return bindings;
}

function createBehaviors(): GetBehaviorDetailsResponse[] {
  /** What ZMK sends for a behavior that takes no value: nothing. */
  const noParameters: GetBehaviorDetailsResponse["metadata"] = [];
  const keyUsage = {
    name: "Key or consumer usage",
    hidUsage: { keyboardMax: 0xe7, consumerMax: 0x029f },
  };
  const layer = { name: "Layer", layerId: {} };

  return [
    {
      id: WAFER_BEHAVIOR_IDS.keyPress,
      displayName: "Key Press",
      metadata: [{ param1: [keyUsage], param2: [] }],
    },
    {
      id: WAFER_BEHAVIOR_IDS.transparent,
      displayName: "Transparent",
      metadata: noParameters,
    },
    {
      id: WAFER_BEHAVIOR_IDS.none,
      displayName: "None",
      metadata: noParameters,
    },
    {
      id: WAFER_BEHAVIOR_IDS.keyToggle,
      displayName: "Key Toggle",
      metadata: [{ param1: [keyUsage], param2: [] }],
    },
    {
      id: WAFER_BEHAVIOR_IDS.stickyKey,
      displayName: "Sticky Key",
      metadata: [{ param1: [keyUsage], param2: [] }],
    },
    {
      id: WAFER_BEHAVIOR_IDS.graveEscape,
      displayName: "Grave/Escape",
      metadata: noParameters,
    },
    {
      id: WAFER_BEHAVIOR_IDS.momentaryLayer,
      displayName: "Momentary Layer",
      metadata: [{ param1: [layer], param2: [] }],
    },
    {
      id: WAFER_BEHAVIOR_IDS.toggleLayer,
      displayName: "Toggle Layer",
      metadata: [{ param1: [layer], param2: [] }],
    },
    {
      id: WAFER_BEHAVIOR_IDS.toLayer,
      displayName: "To Layer",
      metadata: [{ param1: [layer], param2: [] }],
    },
    {
      id: WAFER_BEHAVIOR_IDS.stickyLayer,
      displayName: "Sticky Layer",
      metadata: [{ param1: [layer], param2: [] }],
    },
    {
      id: WAFER_BEHAVIOR_IDS.bluetooth,
      displayName: "Bluetooth",
      metadata: [
        {
          param1: [
            { name: "Clear Selected Profile", constant: 0 },
            { name: "Next Profile", constant: 1 },
            { name: "Previous Profile", constant: 2 },
            { name: "Clear All Profiles", constant: 4 },
          ],
          param2: [],
        },
        {
          param1: [
            { name: "Select Profile", constant: 3 },
            { name: "Disconnect Profile", constant: 5 },
          ],
          param2: [{ name: "Profile", range: { min: 0, max: 5 } }],
        },
      ],
    },
    {
      id: WAFER_BEHAVIOR_IDS.outputSelection,
      displayName: "Output Selection",
      metadata: [
        {
          param1: [
            { name: "Toggle Outputs", constant: 0 },
            { name: "USB Output", constant: 1 },
            { name: "BLE Output", constant: 2 },
            { name: "No Output", constant: 3 },
          ],
          param2: [],
        },
      ],
    },
    {
      id: WAFER_BEHAVIOR_IDS.modTap,
      displayName: "Mod-Tap",
      metadata: [{ param1: [keyUsage], param2: [keyUsage] }],
    },
    {
      id: WAFER_BEHAVIOR_IDS.layerTap,
      displayName: "Layer-Tap",
      metadata: [{ param1: [layer], param2: [keyUsage] }],
    },
    {
      id: WAFER_BEHAVIOR_IDS.mouseClick,
      displayName: "Mouse Key Press",
      metadata: [
        {
          param1: [
            { name: "MB1", constant: 1 },
            { name: "MB2", constant: 2 },
            { name: "MB3", constant: 4 },
            { name: "MB4", constant: 8 },
            { name: "MB5", constant: 16 },
          ],
          param2: [],
        },
      ],
    },
    {
      id: WAFER_BEHAVIOR_IDS.mouseMove,
      displayName: "Mouse Move",
      metadata: [],
    },
    {
      id: WAFER_BEHAVIOR_IDS.mouseScroll,
      displayName: "Mouse Scroll",
      metadata: [],
    },
    {
      id: WAFER_BEHAVIOR_IDS.rgbUnderglow,
      displayName: "Underglow",
      metadata: [
        {
          param1: [
            { name: "Toggle On/Off", constant: 0 },
            { name: "Turn On", constant: 1 },
            { name: "Turn OFF", constant: 2 },
            { name: "Hue Up", constant: 3 },
            { name: "Hue Down", constant: 4 },
            { name: "Saturation Up", constant: 5 },
            { name: "Saturation Down", constant: 6 },
            { name: "Brightness Up", constant: 7 },
            { name: "Brightness Down", constant: 8 },
            { name: "Speed Up", constant: 9 },
            { name: "Speed Down", constant: 10 },
            { name: "Next Effect", constant: 11 },
            { name: "Previous Effect", constant: 12 },
          ],
          param2: [],
        },
      ],
    },
    {
      id: WAFER_BEHAVIOR_IDS.backlight,
      displayName: "Backlight",
      metadata: [
        {
          param1: [
            { name: "Toggle On/Off", constant: 2 },
            { name: "Turn On", constant: 0 },
            { name: "Turn OFF", constant: 1 },
            { name: "Increase Brightness", constant: 3 },
            { name: "Decrease Brightness", constant: 4 },
            { name: "Cycle Brightness", constant: 5 },
          ],
          param2: [],
        },
        {
          param1: [{ name: "Set Brightness", constant: 6 }],
          param2: [{ name: "Brightness", range: { min: 0, max: 100 } }],
        },
      ],
    },
    {
      id: WAFER_BEHAVIOR_IDS.externalPower,
      displayName: "External Power",
      metadata: [],
    },
    {
      id: WAFER_BEHAVIOR_IDS.reset,
      displayName: "Reset",
      metadata: noParameters,
    },
    {
      id: WAFER_BEHAVIOR_IDS.bootloader,
      displayName: "Bootloader",
      metadata: noParameters,
    },
    {
      id: WAFER_BEHAVIOR_IDS.studioUnlock,
      displayName: "Studio Unlock",
      metadata: noParameters,
    },
    {
      id: WAFER_BEHAVIOR_IDS.capsWord,
      displayName: "Caps Word",
      metadata: noParameters,
    },
    {
      id: WAFER_BEHAVIOR_IDS.keyRepeat,
      displayName: "Key Repeat",
      metadata: noParameters,
    },
    {
      id: WAFER_BEHAVIOR_IDS.softOff,
      displayName: "Soft Off",
      metadata: noParameters,
    },
    {
      id: WAFER_BEHAVIOR_IDS.copyLineMacro,
      displayName: "Copy Line Macro",
      metadata: noParameters,
    },
    {
      id: WAFER_BEHAVIOR_IDS.bracketTapDance,
      displayName: "Bracket Tap Dance",
      metadata: noParameters,
    },
  ];
}

/**
 * The real WAFER: 36 keys, positions from `wafer_layout.dtsi` in the firmware
 * repository, and a keymap close to the one it ships with. This is the demo.
 */
const WAFER_KEYS =
  "0 176 -15|126 43 -5|252 0 0|355 17 0|458 33 0|947 33 0|1050 17 0|1153 0 0|1279 43 5|1405 176 15|27 275 -15|135 146 -5|252 103 0|355 120 0|458 136 0|947 136 0|1050 120 0|1153 103 0|1270 146 5|1378 275 15|53 375 -15|144 248 -5|252 206 0|355 222 0|458 239 0|947 239 0|1050 222 0|1153 206 0|1261 248 5|1352 375 15|367 364 0|485 376 12|599 411 25|806 411 -25|920 376 -12|1038 364 0";

const parseKeys = (text: string): PhysicalLayout["keys"] =>
  text.split("|").map((entry) => {
    const [x, y, degrees] = entry.split(" ").map(Number);
    return {
      width: 100,
      height: 100,
      x,
      y,
      r: degrees * 100,
      rx: x + 50,
      ry: y + 50,
    };
  });

const shifted = (usage: number) => 0x02000000 + keyboard(usage);

function createWaferLayers(): { name: string; bindings: BehaviorBinding[] }[] {
  const ids = WAFER_BEHAVIOR_IDS;
  const key = (usage: number) => keyPress(keyboard(usage));
  const row = (text: string) =>
    Array.from(text, (letter) => {
      const index = "abcdefghijklmnopqrstuvwxyz".indexOf(letter);
      if (index >= 0) return key(4 + index);
      return key({ ";": 0x33, ",": 0x36, ".": 0x37, "/": 0x38 }[letter] ?? 0);
    });
  const open = (count: number) => Array.from({ length: count }, transparent);
  const digits = Array.from({ length: 10 }, (_, index) => 0x1e + index);

  return [
    {
      name: "Base",
      bindings: [
        ...row("qwertyuiop"),
        ...row("asdfghjkl;"),
        ...row("zxcvbnm,./"),
        key(0xe3),
        binding(ids.layerTap, 1, keyboard(0x2b)),
        key(0x2c),
        binding(ids.modTap, keyboard(0xe1), keyboard(0x28)),
        binding(ids.layerTap, 2, keyboard(0x2a)),
        key(0xe6),
      ],
    },
    {
      name: "Number",
      bindings: [
        ...digits.map(key),
        ...[0, 1, 2, 3, 4].map((profile) => binding(ids.bluetooth, 3, profile)),
        key(0x50),
        key(0x51),
        key(0x52),
        key(0x4f),
        transparent(),
        key(0x29),
        ...open(4),
        key(0x4a),
        key(0x4e),
        key(0x4b),
        key(0x4d),
        transparent(),
        ...open(5),
        binding(ids.toggleLayer, 3),
      ],
    },
    {
      name: "Symbol",
      bindings: [
        ...digits.map((usage) => keyPress(shifted(usage))),
        ...open(5),
        ...[0x2d, 0x2e, 0x2f, 0x30, 0x31].map(key),
        ...open(5),
        ...[0x2d, 0x2e, 0x2f, 0x30, 0x31].map((usage) =>
          keyPress(shifted(usage)),
        ),
        ...open(6),
      ],
    },
    {
      name: "Media",
      bindings: [
        binding(ids.studioUnlock),
        ...open(6),
        keyPress(consumer(0xe2)),
        keyPress(consumer(0xcd)),
        transparent(),
        keyPress(consumer(0x70)),
        keyPress(consumer(0x6f)),
        ...open(4),
        keyPress(consumer(0xb6)),
        keyPress(consumer(0xea)),
        keyPress(consumer(0xe9)),
        keyPress(consumer(0xb5)),
        ...open(15),
        binding(ids.toggleLayer, 3),
      ],
    },
  ];
}

export function createWaferFixture(): MockDeviceFixture {
  const ids = WAFER_BEHAVIOR_IDS;
  const without: number[] = [
    ids.rgbUnderglow,
    ids.backlight,
    ids.externalPower,
    ids.mouseMove,
    ids.mouseScroll,
  ];
  return {
    label: "Wafer Studio Demo",
    deviceInfo: {
      name: "WAFER",
      serialNumber: new Uint8Array([0x57, 0x46, 0x52, 0x33, 0x36]),
    },
    behaviors: createBehaviors().filter(({ id }) => !without.includes(id)),
    physicalLayouts: [{ name: "Wafer Layout", keys: parseKeys(WAFER_KEYS) }],
    activePhysicalLayoutIndex: 0,
    keymap: {
      layers: createWaferLayers().map(({ name, bindings }, id) => {
        if (bindings.length !== 36) {
          throw new Error(`WAFER layer ${name} has ${bindings.length} keys`);
        }
        return { id, name, bindings };
      }),
      availableLayers: 4,
      maxLayerNameLength: 16,
    },
  };
}

/** A plain 60 % board: row-staggered, 61 keys, two layers. For testing. */
export function createSixtyFixture(): MockDeviceFixture {
  const ids = WAFER_BEHAVIOR_IDS;
  const rows: [number[], number[]][] = [
    [
      [...Array(13).fill(100), 200],
      [
        0x29, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x2d,
        0x2e, 0x2a,
      ],
    ],
    [
      [150, ...Array(12).fill(100), 150],
      [
        0x2b, 0x14, 0x1a, 0x08, 0x15, 0x17, 0x1c, 0x18, 0x0c, 0x12, 0x13, 0x2f,
        0x30, 0x31,
      ],
    ],
    [
      [175, ...Array(11).fill(100), 225],
      [
        0x39, 0x04, 0x16, 0x07, 0x09, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x33, 0x34,
        0x28,
      ],
    ],
    [
      [225, ...Array(10).fill(100), 275],
      [0xe1, 0x1d, 0x1b, 0x06, 0x19, 0x05, 0x11, 0x10, 0x36, 0x37, 0x38, 0xe5],
    ],
    [
      [125, 125, 125, 625, 125, 125, 125, 125],
      [0xe0, 0xe3, 0xe2, 0x2c, 0xe6, 0xe7, 0, 0xe4],
    ],
  ];
  const keys: PhysicalLayout["keys"] = [];
  const base: BehaviorBinding[] = [];
  rows.forEach(([widths, usages], y) => {
    let x = 0;
    widths.forEach((width, index) => {
      keys.push({ width, height: 100, x, y: y * 100, r: 0, rx: 0, ry: 0 });
      x += width;
      base.push(
        usages[index] === 0
          ? binding(ids.momentaryLayer, 1)
          : keyPress(keyboard(usages[index])),
      );
    });
  });
  const upper = base.map(transparent);
  for (let index = 1; index < 13; index += 1) {
    upper[index] = keyPress(keyboard(0x39 + index));
  }
  return {
    label: "Sixty Demo",
    deviceInfo: {
      name: "Sixty",
      serialNumber: new Uint8Array([0x36, 0x30]),
    },
    behaviors: createBehaviors(),
    physicalLayouts: [{ name: "ANSI", keys }],
    activePhysicalLayoutIndex: 0,
    keymap: {
      layers: [
        { id: 0, name: "Base", bindings: base },
        { id: 1, name: "Fn", bindings: upper },
      ],
      availableLayers: 6,
      maxLayerNameLength: 16,
    },
  };
}

export function createWaferMockFixture(): MockDeviceFixture {
  return {
    label: "Wafer Studio Demo",
    deviceInfo: {
      name: "Wafer Split 42",
      serialNumber: new Uint8Array([
        0x57, 0x46, 0x52, 0x2d, 0x30, 0x30, 0x30, 0x31,
      ]),
    },
    behaviors: createBehaviors(),
    physicalLayouts: [createWaferGeometry(), createWaferGeometry(30)],
    activePhysicalLayoutIndex: 0,
    keymap: {
      layers: [
        {
          id: 0,
          name: "Base",
          bindings: assertBindings("Base", createBaseBindings()),
        },
        {
          id: 1,
          name: "Navigation",
          bindings: assertBindings("Navigation", createNavigationBindings()),
        },
        {
          id: 2,
          name: "Symbols",
          bindings: assertBindings("Symbols", createSymbolBindings()),
        },
        {
          id: 3,
          name: "Media",
          bindings: assertBindings("Media", createMediaBindings()),
        },
      ],
      availableLayers: 4,
      maxLayerNameLength: 16,
    },
  };
}
