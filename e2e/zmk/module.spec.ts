// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* ZMK with the module from protocol/: the keyboard tells what it is made of. */
import { connect, expect, program, test } from "./keyboard.ts";

test("a locked keyboard says how to unlock it, and then tells everything", async ({
  keyboard,
  page,
  studio,
}) => {
  await keyboard.start(program("module"));
  await connect(studio);
  await expect(studio.panel).toContainText("Press the unlock key");
  await keyboard.unlock();
  await expect(studio.panel.locator(".rooms")).toBeVisible();

  await studio.room("Firmware");
  for (const what of ["My mail", "Shift or Caps", "180 ms, balanced"])
    await expect(studio.panel).toContainText(what);
  await studio.room("Layers");
  await studio.layer("Both").click();
  await expect(studio.panel.locator(".head")).toContainText(
    "Lower Layer and Raise Layer together",
  );

  await page.locator(".code-open").click();
  await expect(page.locator(".code-lines")).toContainText("&email");
});

test("the timing of a hold is the one in the firmware", async ({
  keyboard,
  studio,
}) => {
  await keyboard.start(program("module"));
  await connect(studio);
  await expect(studio.panel).toContainText("Press the unlock key");
  await keyboard.unlock();
  await expect(studio.panel.locator(".rooms")).toBeVisible();
  await studio.room("Firmware");
  await expect(studio.panel).toContainText("180 ms, balanced");

  await studio.choose(16);
  await studio.way("Tap and hold");
  await studio.panel.locator(".hands .tile").first().click();
  await expect(studio.button("Fine tuning")).toContainText("180 ms");
  await studio.button("Fine tuning").click();
  await expect(
    studio.panel.getByRole("radio", { name: "After a whole tap" }),
  ).toBeChecked();
  await expect(studio.panel).not.toContainText("does not tell its timing");
});

test("the board follows the layer that is held", async ({
  keyboard,
  page,
  studio,
}) => {
  await keyboard.start(program("module"));
  await connect(studio);
  await expect(studio.panel).toContainText("Press the unlock key");
  await keyboard.unlock();
  await expect(studio.panel.locator(".rooms")).toBeVisible();
  const open = page.locator(".layer[data-open]");
  await expect(open).toContainText("Default");
  await keyboard.press("left thumb 2");
  await expect(page.locator(".layer[data-on]")).toContainText(["Lower"]);
  await keyboard.release("left thumb 2");
  await expect(page.locator(".layer[data-on]")).toHaveCount(0);
});
