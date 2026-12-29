// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "./parts.ts";

test("a new layer, with its name, its keys and the key that opens it", async ({
  studio,
}) => {
  await studio.open("wafer");
  await studio.startLayer("Arrows");
  await expect(studio.panel).toContainText("Hold to open");
  await studio.isSaved();
  await studio.button("Add the layer").click();
  await expect(studio.layer("Arrows")).toBeVisible();
  await expect(studio.save).toHaveText(/Save \d+ keys/);
  await expect(studio.message).toContainText("for Arrows");
  await expect(studio.panel.locator(".head")).toContainText("Hold");
  await studio.undo();
  await expect(studio.layer("Arrows")).toHaveCount(0);
  await expect(studio.changedKeys).toHaveCount(0);
  await studio.page.keyboard.press("Control+Shift+z");
  await expect(studio.layer("Arrows")).toBeVisible();
});

test("ready-made keys go onto a layer that is there", async ({ studio }) => {
  await studio.open("wafer");
  await studio.startLayer("F keys");
  await studio.panel.getByRole("radio", { name: "Symbol" }).click();
  await studio.button(/^Put \d+ keys on Symbol$/).click();
  await expect(studio.save).toHaveText(/Save \d+ keys/);
});

test("removing a layer can be undone on the spot", async ({ page, studio }) => {
  await studio.open("wafer");
  await studio.layer("Symbol").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(studio.layer("Symbol")).toHaveCount(0);
  await studio.message.getByRole("button", { name: "Undo" }).click();
  await expect(studio.layer("Symbol")).toBeVisible();
});

test("the mouse moves only after a new firmware, and it says so", async ({
  studio,
}) => {
  await studio.open("wafer");
  await studio.startLayer("Mouse");
  await expect(studio.panel).toContainText("after your next firmware build");
  await studio.button("Add the layer").click();
  await studio.room("Firmware");
  await expect(studio.panel).toContainText("For your next firmware");
  await expect(studio.panel).toContainText("keys that need it");
});

/*
 * Every ready-made layer on every keyboard: it is added, something opens it, and
 * one undo takes all of it back.
 */
const BOARDS = [
  "corne",
  "wafer",
  "lily58",
  "sofle",
  "kyria",
  "glove80",
  "planck",
  "numpad",
  "tkl",
  "bt60",
  "tofu65",
  "cradio",
  "jian",
  "reviung41",
];
for (const board of BOARDS) {
  test(`every new layer on ${board}`, async ({ page, studio }) => {
    test.setTimeout(150_000);
    await studio.open(board);
    const tabs = studio.layers.locator(".layer");
    const before = await tabs.count();
    const titles = await studio.panel
      .locator(".purposes button:enabled")
      .allInnerTexts();
    expect(titles.length).toBeGreaterThan(0);
    const back = async (what: string) => {
      await page.keyboard.press("Escape");
      await studio.undo();
      await expect(tabs, `${what} is undone`).toHaveCount(before);
      await expect(studio.changedKeys).toHaveCount(0);
      await tabs.first().click();
    };

    for (const title of titles) {
      await studio.startLayer(title);
      const go = studio.panel.locator(".new-layer .go");
      const label = (await go.count()) ? await go.innerText() : "";
      if (label !== "Add the layer") {
        // No room, or no free key: both are said, and there is a way on.
        await expect(studio.panel).toContainText(
          /Make room|choose the key|Put \d+ keys/,
        );
        await studio.button("Back").click();
        continue;
      }
      await go.click();
      await expect(tabs, title).toHaveCount(before + 1);
      await expect(studio.panel.locator(".head")).not.toContainText(
        "No key opens it",
      );
      await back(title);
    }

    const set = studio.panel.locator(".whole");
    if (!(await set.count())) return;
    await set.click();
    const add = studio.panel.locator(".new-layer .go");
    const label = await add.innerText();
    if (!label.startsWith("Add") || !(await add.isEnabled())) return;
    await add.click();
    await expect.poll(() => tabs.count()).toBeGreaterThan(before);
    for (let index = before; index < (await tabs.count()); index++) {
      await tabs.nth(index).click();
      await expect(studio.panel.locator(".head")).not.toContainText(
        "No key opens it",
      );
    }
    await back("the set");
  });
}
