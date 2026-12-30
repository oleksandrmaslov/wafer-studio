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
  type Keyboard,
  type KeyName,
} from "./keyboard.ts";
import type { Studio } from "../parts.ts";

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

/** Takes the files from Studio, builds a firmware from them and puts it on. */
async function flash(keyboard: Keyboard, studio: Studio, name: string) {
  await studio.room("Firmware");
  const files = new Map<string, string>();
  studio.page.on("download", (file) => {
    void file.path().then((path) => {
      files.set(file.suggestedFilename(), readFileSync(path, "utf8"));
    });
  });
  await studio.button("Download the files").click();
  const find = (end: string) =>
    [...files].find(([file]) => file.endsWith(end))?.[1];
  await expect.poll(() => find(".keymap")).toBeTruthy();
  await studio.page.waitForTimeout(500);
  const [keymap, conf] = [find(".keymap") ?? "", find(".conf") ?? ""];

  const config = mkdtempSync(join(tmpdir(), "zmk-config-"));
  cpSync(PLAIN, config, { recursive: true });
  writeFileSync(
    join(config, "native_sim.keymap"),
    // The only line that knows of the simulator.
    keymap.replace(
      "#include <behaviors.dtsi>",
      '#include <behaviors.dtsi>\n#include "board.dtsi"',
    ),
  );
  writeFileSync(
    join(config, "native_sim.conf"),
    `${readFileSync(join(PLAIN, "native_sim.conf"), "utf8")}\n${conf}`,
  );

  await keyboard.start(buildFirmware(name, config));
  await connect(studio);
  await studio.room("Firmware");
  await expect(studio.panel).toContainText("Your new firmware is there");
  await studio.button("Use the new keymap").click();
  await expect(studio.panel).not.toContainText("Your new firmware is there");
  return { conf, keymap };
}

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
  const { conf } = await flash(keyboard, studio, "from-studio");
  expect(conf).toContain("CONFIG_ZMK_POINTING=y");
  const log = await keyboard.type("J", "left thumb 3");
  expect(log).toContain("mouse_move");
});

test("another timing for one hold: built, and the same fingers type a letter", async ({
  keyboard,
  studio,
}) => {
  test.setTimeout(360_000);
  const [F, SHIFT] = [16, 0xe1];
  /** F goes down, J is tapped, F comes up. All of it in a quarter second. */
  const roll = async () => {
    const before = keyboard.log.length;
    await keyboard.press("F");
    await keyboard.press("J");
    await keyboard.release("J");
    await keyboard.release("F");
    await studio.page.waitForTimeout(500);
    return keyboard.log.slice(before).join("");
  };
  await keyboard.start(program("plain"));
  await connect(studio);
  await expect(studio.panel.locator(".rooms")).toBeVisible();
  await studio.choose(F);
  await studio.way("Tap and hold");
  await studio.panel.locator(".hands .tile").first().click();
  await studio.save.click();
  await studio.isSaved();
  expect(await roll(), "ZMK's own timing makes it Shift").toMatch(sends(SHIFT));

  await studio.button("Fine tuning").click();
  const term = studio.panel.getByRole("slider").first();
  for (let step = 0; step < 4; step += 1) await term.press("PageUp");
  await studio.panel
    .getByRole("radio", { name: "Only when you hold it long enough" })
    .click();
  await expect(studio.key(F)).toHaveAttribute("data-later", "");
  await studio.button("Next firmware").click();
  const { keymap } = await flash(keyboard, studio, "tuned");
  expect(keymap).toContain("&hold_on_f LSHFT F");

  const log = await roll();
  expect(log).toMatch(sends(0x09));
  expect(log, "a letter now, no Shift").not.toMatch(sends(SHIFT));
  expect(await keyboard.type("J", "F"), "held long, still Shift").not.toMatch(
    sends(0x09),
  );

  // It has arrived: nothing waits any more, and it is known by its name.
  await expect(studio.key(F)).not.toHaveAttribute("data-later");
  await studio.choose(F);
  await expect(studio.code).toHaveText("&hold_on_f LSHFT F");
  await studio.panel.locator(".halves button").nth(1).click();
  await studio.button("Fine tuning").click();
  await expect(studio.panel.locator(".tuning [role=status]")).toHaveText(
    "Hold on F is on your keyboard.",
  );
});
