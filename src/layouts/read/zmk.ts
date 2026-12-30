// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/**
 * What a keymap includes from ZMK besides the names of keys, which Studio knows. From
 * app/include/dt-bindings/zmk (MIT, The ZMK Contributors), without the comments. ZMK
 * wants two values for most of these, so the name stands for both.
 */
const COMMANDS: Record<string, string> = {
  BT: "CLR NXT PRV SEL CLR_ALL DISC",
  RGB: "TOG ON OFF HUI HUD SAI SAD BRI BRD SPI SPD EFF EFR EFS COLOR_HSB",
  BL: "ON OFF TOG INC DEC CYCLE SET",
};
/** These come with a value of their own. */
const OPEN = ["BT_SEL", "BT_DISC", "RGB_EFS", "RGB_COLOR_HSB", "BL_SET"];

const commands = Object.entries(COMMANDS).flatMap(([group, names]) =>
  names.split(" ").flatMap((name, value) => {
    const full = `${group}_${name}`;
    return [
      `${full}_CMD ${value}`,
      ...(full === "RGB_COLOR_HSB"
        ? []
        : [`${full} ${value}${OPEN.includes(full) ? "" : " 0"}`]),
    ];
  }),
);

export const ZMK_DEFINES = [
  "__DTS__ 1",
  "BIT(n) (1 << (n))",
  ...commands,
  "RGB_COLOR_HSB_VAL(h, s, v) (((h) << 16) + ((s) << 8) + (v))",
  "RGB_COLOR_HSB(h, s, v) 14 (RGB_COLOR_HSB_VAL(h, s, v))",
  "RGB_COLOR_HSV RGB_COLOR_HSB",
  "OUT_TOG 0",
  "OUT_USB 1",
  "OUT_BLE 2",
  "OUT_NONE 3",
  "EP_OFF 0",
  "EP_ON 1",
  "EP_TOG 2",
  ...["MB1 1", "MB2 2", "MB3 4", "MB4 8", "MB5 16"],
  ...["LCLK 1", "RCLK 2", "MCLK 4"],
  "ZMK_POINTING_DEFAULT_MOVE_VAL 600",
  "ZMK_POINTING_DEFAULT_SCRL_VAL 10",
  // Some files ask whether these are there.
  "MOVE_Y_DECODE(encoded) (encoded)",
  "MOVE_X_DECODE(encoded) (encoded)",
  "ZMK_HID_USAGE(page, id) (((page) << 16) | (id))",
  "HID_USAGE_KEY 0x07",
  "HID_USAGE_CONSUMER 0x0C",
  "MOVE_Y(vert) ((vert) & 0xFFFF)",
  "MOVE_X(hor) (((hor) & 0xFFFF) << 16)",
  "MOVE(hor, vert) (MOVE_X(hor) + MOVE_Y(vert))",
  "MOVE_UP MOVE_Y(-ZMK_POINTING_DEFAULT_MOVE_VAL)",
  "MOVE_DOWN MOVE_Y(ZMK_POINTING_DEFAULT_MOVE_VAL)",
  "MOVE_LEFT MOVE_X(-ZMK_POINTING_DEFAULT_MOVE_VAL)",
  "MOVE_RIGHT MOVE_X(ZMK_POINTING_DEFAULT_MOVE_VAL)",
  "SCRL_UP MOVE_Y(ZMK_POINTING_DEFAULT_SCRL_VAL)",
  "SCRL_DOWN MOVE_Y(-ZMK_POINTING_DEFAULT_SCRL_VAL)",
  "SCRL_LEFT MOVE_X(-ZMK_POINTING_DEFAULT_SCRL_VAL)",
  "SCRL_RIGHT MOVE_X(ZMK_POINTING_DEFAULT_SCRL_VAL)",
]
  .map((line) => `#define ${line}`)
  .join("\n");
