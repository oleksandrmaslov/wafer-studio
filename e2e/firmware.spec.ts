// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { expect, test, type Studio } from "./parts.ts";

/** Everything the Firmware tab can build, with a word that has to be in the file. */
const KINDS = [
  ["Two keys together", "zmk,combos"],
  ["A row of keys in one go", "zmk,behavior-macro"],
  ["One, two or three taps", "zmk,behavior-tap-dance"],
  ["Different with Shift", "zmk,behavior-mod-morph"],
  ["Shift and Ctrl on your letters", "hold-trigger-key-positions"],
  ["When a hold counts as a hold", "zmk,behavior-hold-tap"],
  ["Two layers open a third", "zmk,conditional-layers"],
  ["Turn a knob", "zmk,behavior-sensor-rotate"],
  ["Shift that waits for the next key", "zmk,behavior-sticky-key"],
] as const;

const start = (studio: Studio, title: string) =>
  studio.panel.locator(".w-starts button", { hasText: title }).click();

test("every kind opens, says what is missing, and goes away again", async ({
  studio,
}) => {
  await studio.open("corne");
  await studio.room("Firmware");
  for (const [title] of KINDS) {
    await start(studio, title);
    await expect(studio.panel.locator(".w-head b")).toHaveText(title);
    await expect(studio.panel.locator(".w-foot")).toHaveText(/\w+/);
    await studio.button("Remove it").click();
    await expect(studio.panel.locator(".w-starts")).toBeVisible();
  }
});

test("a combo, from two keys on the board into the file and back", async ({
  page,
  studio,
}) => {
  await studio.open("corne");
  await studio.room("Firmware");
  await start(studio, "Two keys together");
  await studio.key(14).click();
  await studio.key(15).click();
  await studio.button("Done").first().click();
  await studio.button(/^What they do together/).click();
  await studio.panel.getByText("Copy", { exact: true }).first().click();
  await studio.button("Done").last().click();
  await expect(studio.panel).toContainText("For your next firmware");

  const file = await studio.download(() =>
    studio.button("Download the files").click(),
  );
  expect(file.name).toBe("corne.keymap");
  expect(file.text).toContain("zmk,combos");
  expect(file.text).toContain("zmk,keymap");
  expect(file.text.match(/#include <behaviors.dtsi>/g)).toHaveLength(1);

  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: file.name,
      mimeType: "text/plain",
      buffer: Buffer.from(file.text),
    });
  await expect(studio.message).toContainText("corne.keymap is on the board");
  await studio.isSaved();
});

test("which things need a new firmware", async ({ studio }) => {
  await studio.open("corne");
  await studio.room("Firmware");
  await studio.button("Save or new firmware?").click();
  for (const name of ["Combos", "Macros", "Tap dances", "Room for more layers"])
    await expect(studio.panel).toContainText(name);
  await studio.button("Back").click();
  await expect(studio.panel.locator(".w-starts")).toBeVisible();
});

test("a keymap file of another keyboard is not forced onto this one", async ({
  page,
  studio,
}) => {
  await studio.open("corne");
  await page.locator(".name").click();
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles("e2e/fixtures/zmk-config/config/a_macropad.keymap");
  await expect(studio.message).toContainText("Nothing was changed");
  await expect(studio.message).toContainText("3 keys in this file");
  await studio.isSaved();
});

test("test the keys, and print all layers", async ({ page, studio }) => {
  await studio.open("corne");
  await page.locator(".name").click();
  await studio.button("Test the keys").click();
  await expect(studio.panel).toContainText("Press every key once");
  await page.keyboard.press("q");
  await expect(studio.panel).toContainText(/1 of \d+ keys work/);
  await studio.button("Done").click();
  if (!(await studio.button("Print layers").count()))
    await page.locator(".name").click();
  await studio.button("Print layers").click();
  await expect(page.locator("main svg").first()).toBeVisible();
  const picture = await studio.download(() =>
    studio.button("Save as SVG").click(),
  );
  expect(picture.text).toContain("<svg");
  expect(picture.text).toContain("Lower");
});
