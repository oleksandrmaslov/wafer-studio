// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * A keyboard that runs real ZMK as a program on this computer, plugged into the
 * page as if it had a cable. See README.md in e2e/ for how to build them.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test as base, type Studio } from "../parts.ts";

export const SIMULATOR = fileURLToPath(
  new URL("../../protocol/simulator", import.meta.url),
);
/** The folder from setup.sh, and where the keyboards are built. */
export const WORKSPACE = process.env.WAFER_ZMK ?? "";
const BUILDS = process.env.WAFER_ZMK_BUILDS ?? join(WORKSPACE, "build");

export const program = (name: string) => join(BUILDS, name, "zephyr/zmk.exe");

/** Builds a firmware from a folder with a keymap. Takes a minute. */
export function buildFirmware(name: string, config: string): string {
  execFileSync(
    join(SIMULATOR, "build.sh"),
    [WORKSPACE, join(BUILDS, name), config],
    { stdio: "inherit" },
  );
  return program(name);
}

/** Where a key is: row and column of the Corne. */
export const KEYS = {
  Q: [0, 1],
  E: [0, 3],
  A: [1, 1],
  D: [1, 3],
  F: [1, 4],
  J: [1, 7],
  K: [1, 8],
  "left thumb 1": [3, 3],
  "left thumb 2": [3, 4],
  "left thumb 3": [3, 5],
  "right thumb 1": [3, 6],
  "right thumb 2": [3, 7],
} as const satisfies Record<string, readonly [number, number]>;
export type KeyName = keyof typeof KEYS;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export class Keyboard {
  readonly log: string[] = [];
  private child?: ChildProcess;
  private page?: Page;
  /** Its memory. It stays when the keyboard is unplugged or flashed. */
  private readonly flash = join(mkdtempSync(join(tmpdir(), "zmk-")), "flash");
  private isNew = true;

  /** Puts a firmware on it and plugs it in. */
  async start(firmware: string) {
    await this.stop();
    const child = spawn("python3", [
      join(SIMULATOR, "keyboard.py"),
      firmware,
      this.flash,
      ...(this.isNew ? ["--erase"] : []),
    ]);
    this.isNew = false;
    this.child = child;
    child.stderr.on("data", (text) => this.log.push(String(text)));
    createInterface({ input: child.stdout }).on("line", (line) => {
      const said = JSON.parse(line) as { log?: string; studio?: string };
      if (said.log) this.log.push(said.log);
      if (said.studio) {
        void this.page
          ?.evaluate((data) => {
            const { plugged } = window as unknown as Plugged;
            plugged?.(data);
          }, said.studio)
          .catch(() => undefined);
      }
    });
    await expect
      .poll(() => this.log.length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    await wait(500);
  }

  async stop() {
    const { child } = this;
    this.child = undefined;
    if (!child || child.exitCode !== null) return;
    const isOver = new Promise((done) => child.once("exit", done));
    child.stdin?.end();
    await isOver;
  }

  private order(what: object) {
    this.child?.stdin?.write(`${JSON.stringify(what)}\n`);
  }

  /** The browser sees it as a serial port. */
  async plugInto(page: Page) {
    this.page = page;
    await page.exposeFunction("toKeyboard", (studio: string) =>
      this.order({ studio }),
    );
    await page.addInitScript(() => {
      const bytes = (text: string) =>
        Uint8Array.from(atob(text), (sign) => sign.charCodeAt(0));
      const port = {
        readable: undefined as ReadableStream | undefined,
        writable: undefined as WritableStream | undefined,
        getInfo: () => ({ usbVendorId: 1, usbProductId: 2 }),
        async open() {
          this.readable = new ReadableStream({
            start: (control) => {
              Object.assign(window, {
                plugged: (text: string) => control.enqueue(bytes(text)),
              });
            },
          });
          this.writable = new WritableStream({
            write: (data: Uint8Array) =>
              (
                window as unknown as {
                  toKeyboard: (text: string) => Promise<void>;
                }
              ).toKeyboard(btoa(String.fromCharCode(...data))),
          });
        },
        async close() {},
        async forget() {},
        addEventListener() {},
        removeEventListener() {},
      };
      Object.defineProperty(navigator, "serial", {
        value: {
          requestPort: async () => port,
          getPorts: async () => [],
          addEventListener() {},
          removeEventListener() {},
        },
      });
    });
  }

  press = async (key: KeyName) => {
    this.order({ press: KEYS[key] });
    await wait(80);
  };
  release = async (key: KeyName) => {
    this.order({ release: KEYS[key] });
    await wait(80);
  };

  /**
   * Taps a key while others are held, and says what the firmware sent to the
   * computer meanwhile.
   */
  async type(key: KeyName, ...held: KeyName[]): Promise<string> {
    const before = this.log.length;
    for (const hold of held) {
      await this.press(hold);
      // Longer than a tap.
      await wait(350);
    }
    await this.press(key);
    await this.release(key);
    await wait(150);
    for (const hold of [...held].reverse()) await this.release(hold);
    await wait(250);
    return this.log.slice(before).join("");
  }

  /** The unlock key of the simulated Corne: both thumbs and the first key. */
  async unlock() {
    this.order({ press: [3, 4] });
    this.order({ press: [3, 7] });
    this.order({ press: [1, 0] });
    this.order({ release: [1, 0] });
    this.order({ release: [3, 7] });
    this.order({ release: [3, 4] });
    await wait(500);
  }
}
interface Plugged {
  plugged?: (text: string) => void;
}

export const test = base.extend<{ keyboard: Keyboard }>({
  keyboard: async ({ page }, use) => {
    const keyboard = new Keyboard();
    await keyboard.plugInto(page);
    await use(keyboard);
    await keyboard.stop();
  },
});

/** Opens the page and connects. Again after every new firmware. */
export async function connect(studio: Studio) {
  await studio.page.goto("");
  await studio.page.getByRole("button", { name: "Connect by cable" }).click();
}
export { expect };
