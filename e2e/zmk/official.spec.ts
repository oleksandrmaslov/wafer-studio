// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* Official ZMK, with one layer and room for six. Real keys are pressed. */
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildFirmware,
  connect,
  expect,
  program,
  SIMULATOR,
  test,
  type KeyName,
} from "./keyboard.ts";

const PLAIN = join(SIMULATOR, "plain");
/** What the firmware writes when it sends a key. */
const sends = (code: number) =>
  new RegExp(`keycode 0x${code.toString(16).padStart(2, "0")}\\b`, "i");
const THUMBS: Record<string, KeyName> = {
  Backspace: "left thumb 2",
  Space: "left thumb 3",
  Enter: "right thumb 1",
  Delete: "right thumb 2",
};

test("a layer from Studio works on the keyboard, and stays there", async ({
  keyboard,
  studio,
}) => {
  await keyboard.start(program("plain"));
  await connect(studio);
  await studio.startLayer("Arrows");
  const thumb = await studio.panel
    .locator(".new-layer")
    .getByRole("radio", { name: /^(Space|Enter|Backspace|Delete)$/ })
    .first()
    .innerText();
  await studio.button("Add the layer").click();
  await studio.save.click();
  await studio.isSaved();

  expect(await keyboard.type("J", THUMBS[thumb])).toMatch(sends(0x51));
  expect(await keyboard.type("J"), "a tap is what it was").toMatch(sends(0x0d));

  await keyboard.start(program("plain"));
  await connect(studio);
  await expect(studio.layer("Arrows"), "after unplugging").toBeVisible();
  expect(await keyboard.type("J", THUMBS[thumb])).toMatch(sends(0x51));
});

test("a complete set: every layer opens with its own thumb", async ({
  keyboard,
  studio,
}) => {
  await keyboard.start(program("plain"));
  await connect(studio);
  await studio.panel.locator(".whole").click();
  const parts = await studio.panel
    .locator(".parts [aria-checked=true]")
    .allInnerTexts();
  const holds = Object.fromEntries(
    parts.map((text) => {
      const [name, hold] = text.split("\n");
      return [name, THUMBS[hold.replace(/^Hold (left |right )?/, "")]];
    }),
  );
  await studio.button(/^Add 4 layers$/).click();
  await studio.save.click();
  await studio.isSaved();

  expect(await keyboard.type("J", holds.Arrows)).toMatch(sends(0x51));
  // The middle of the number pad and of the F keys, under the free hand.
  const middle = (name: string): KeyName =>
    holds[name].startsWith("left") ? "K" : "D";
  expect(await keyboard.type(middle("Numbers"), holds.Numbers)).toMatch(
    sends(0x22),
  );
  expect(await keyboard.type(middle("F keys"), holds["F keys"])).toMatch(
    sends(0x3e),
  );
  expect(await keyboard.type("left thumb 3"), "Space is Space").toMatch(
    sends(0x2c),
  );
});

test("what only a firmware can do: into the file, built, and it works", async ({
  keyboard,
  studio,
}) => {
  test.setTimeout(360_000);
  await keyboard.start(program("plain"));
  await connect(studio);
  await studio.startLayer("Mouse");
  await studio.button("Add the layer").click();
  await studio.save.click();
  await studio.isSaved();
  await studio.room("Firmware");

  const files = new Map<string, string>();
  studio.page.on("download", (file) => {
    void file.path().then(async (path) => {
      const { readFile } = await import("node:fs/promises");
      files.set(file.suggestedFilename(), await readFile(path, "utf8"));
    });
  });
  await studio.button("Download the files").click();
  await expect.poll(() => files.size).toBe(2);
  const [keymap] = [...files].filter(([name]) => name.endsWith(".keymap"));
  const [conf] = [...files].filter(([name]) => name.endsWith(".conf"));
  expect(conf[1]).toContain("CONFIG_ZMK_POINTING=y");

  const config = mkdtempSync(join(tmpdir(), "zmk-config-"));
  cpSync(PLAIN, config, { recursive: true });
  writeFileSync(
    join(config, "native_sim.keymap"),
    // The only line that knows of the simulator.
    keymap[1].replace(
      "#include <behaviors.dtsi>",
      '#include <behaviors.dtsi>\n#include "board.dtsi"',
    ),
  );
  writeFileSync(
    join(config, "native_sim.conf"),
    `${readFileSync(join(PLAIN, "native_sim.conf"), "utf8")}\n${conf[1]}`,
  );

  await keyboard.start(buildFirmware("from-studio", config));
  await connect(studio);
  await studio.room("Firmware");
  await expect(studio.panel).toContainText("Your new firmware is there");
  await studio.button("Use the new keymap").click();
  await expect(studio.panel).not.toContainText("Your new firmware is there");
  const log = await keyboard.type("J", "left thumb 3");
  expect(log).toContain("mouse_move");
});
