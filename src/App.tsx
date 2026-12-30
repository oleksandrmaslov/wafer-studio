// Modified by Oleksandr Maslov for Wafer Studio, 2026.
// Based on ZMK Studio, licensed under Apache-2.0.
// SPDX-License-Identifier: Apache-2.0

import { connect as gattConnect } from "@zmkfirmware/zmk-studio-ts-client/transport/gatt";
import { connect as serialConnect } from "@zmkfirmware/zmk-studio-ts-client/transport/serial";
import {
  connect as tauriBleConnect,
  list_devices as bleListDevices,
} from "./tauri/ble";
import {
  connect as tauriSerialConnect,
  list_devices as serialListDevices,
} from "./tauri/serial";
import { openLinksOutside } from "./tauri/links";
import type { TransportFactory } from "./studio/view/Hello";
import { mayUse } from "./studio/where";
import View from "./studio/view/View";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: object;
  }
}

const isDesktopApp = Boolean(window.__TAURI_INTERNALS__);
if (isDesktopApp) openLinksOutside();

// Browsers only offer Web Bluetooth for this on Linux. The desktop app has both
// everywhere and lists the keyboards itself.
const TRANSPORTS: TransportFactory[] = [
  ...(navigator.serial && mayUse("serial")
    ? [{ label: "USB", connect: serialConnect }]
    : []),
  ...(navigator.bluetooth &&
  mayUse("bluetooth") &&
  navigator.userAgent.includes("Linux")
    ? [{ label: "BLE", connect: gattConnect }]
    : []),
  ...(isDesktopApp
    ? [
        {
          label: "BLE",
          isWireless: true,
          pick_and_connect: { connect: tauriBleConnect, list: bleListDevices },
        },
        {
          label: "USB",
          pick_and_connect: {
            connect: tauriSerialConnect,
            list: serialListDevices,
          },
        },
      ]
    : []),
];

export default function App() {
  return <View transports={TRANSPORTS} />;
}
