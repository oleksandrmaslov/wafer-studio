// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "./parts.ts";

/** F, in the middle of the home row of the WAFER. */
const F = 13;

test.beforeEach(({ studio }) => studio.open("wafer"));

test("every way to type something", async ({ studio }) => {
  await studio.choose(F);
  await expect(studio.code).toHaveText("&kp F");
  await studio.way("Next key");
  await expect(studio.code).toHaveText("&sk F");
  await studio.way("Stays down");
  await expect(studio.code).toHaveText("&kt F");
  await studio.tile("G").click();
  await expect(studio.code, "the value keeps the way").toHaveText("&kt G");
  await studio.way("Press");
  await expect(studio.code).toHaveText("&kp G");
  await studio.undo(4);
  await expect(studio.code).toHaveText("&kp F");
  await studio.isSaved();

  await studio.way("Caps word");
  await expect(studio.code).toHaveText("&caps_word");
  await studio.way("Repeat");
  await expect(studio.code).toHaveText("&key_repeat");
  await studio.way("Esc or");
  await expect(studio.code).toHaveText("&gresc");
});

test("a tap and a hold on one key", async ({ studio }) => {
  await studio.choose(F);
  await studio.way("Tap and hold");
  await expect(studio.code, "nothing yet").toHaveText("&kp F");
  await studio.panel.locator(".hands .tile").nth(5).click();
  await expect(studio.code).toHaveText("&mt RCTRL F");
  await studio.panel.locator(".halves button").first().click();
  await studio.tile("J").click();
  await expect(studio.code, "the tap keeps the hold").toHaveText("&mt RCTRL J");
  await studio.panel.locator(".halves button").nth(1).click();
  await studio.panel.locator(".tile", { hasText: "Number" }).click();
  await expect(studio.code).toHaveText("&lt 1 J");
  await studio.button("No hold").click();
  await expect(studio.code).toHaveText("&kp J");
});

test("every way to open a layer", async ({ studio }) => {
  await studio.choose(F);
  await studio.family("Layer");
  await studio.way("On and off");
  await expect(studio.code, "it needs a layer first").toHaveText("&kp F");
  const layer = (name: string) =>
    studio.panel.locator(".tile", { hasText: name }).click();
  await layer("Symbol");
  await expect(studio.code).toHaveText("&tog 2");
  await studio.way("Go there");
  await expect(studio.code).toHaveText("&to 2");
  await layer("Base");
  await expect(studio.code).toHaveText("&to 0");
  await studio.way("Next key");
  await layer("Number");
  await expect(studio.code).toHaveText("&sl 1");
  await studio.way("While held");
  await expect(studio.code).toHaveText("&mo 1");
});

test("mouse, computers, the keyboard itself, and what somebody built", async ({
  studio,
}) => {
  const tile = (name: string) =>
    studio.panel.locator(".tile", { hasText: name }).first().click();
  await studio.choose(F);
  await studio.family("Mouse");
  await tile("Right click");
  await expect(studio.code).toHaveText("&mkp RCLK");
  await studio.family("Connect");
  await tile("Computer 3");
  await expect(studio.code).toHaveText("&bt BT_SEL 2");
  await studio.tile("Disconnect Computer 2").click();
  await expect(studio.code).toHaveText("&bt BT_DISC 1");
  await tile("Cable");
  await expect(studio.code).toHaveText("&out OUT_USB");
  await studio.family("System");
  await tile("Bootloader");
  await expect(studio.code).toHaveText("&bootloader");
  await studio.family("Yours");
  await studio.panel.locator(".tile.own").first().click();
  await expect(studio.panel.locator(".head b")).toContainText("racket");
  await studio.button("Put it back").click();
  await expect(studio.code).toHaveText("&kp F");
  await studio.isSaved();
});

test("press the key instead of looking for it", async ({ page, studio }) => {
  await studio.choose(F);
  await studio.way("Next key");
  await page.keyboard.press("Enter");
  await expect(page.locator(".board .key[data-live]")).toHaveCount(1);
  await page.keyboard.press("Shift");
  await expect(studio.code).toHaveText("&sk LSHFT");
});

test("carry a key from the panel onto the board", async ({ page, studio }) => {
  await studio.choose(F);
  const from = studio.tile("Esc");
  await from.scrollIntoViewIfNeeded();
  const start = (await from.boundingBox())!;
  const end = (await studio.key(3).boundingBox())!;
  await page.mouse.move(start.x + 10, start.y + 10);
  await page.mouse.down();
  await page.mouse.move(end.x + 30, end.y + 30, { steps: 8 });
  await page.mouse.up();
  await expect(studio.face(3)).toContainText("Esc");
});

test("find a sign, and the key that types it", async ({ page, studio }) => {
  await page.keyboard.press("/");
  await page.keyboard.type("{");
  await expect(page.locator(".board .key[data-lit]")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(studio.panel.locator(".families")).toBeVisible();
});

test("save, look at the changes, go back to a version", async ({ studio }) => {
  await studio.panel.locator(".set").first().click();
  await studio.panel.locator(".options .go").click();
  await expect(studio.save).toHaveText(/^Save 8 keys/);
  await expect(studio.changedKeys).toHaveCount(8);
  await studio.room("Changes");
  await expect(studio.panel.locator(".change")).toHaveCount(8);
  await studio.save.click();
  await studio.isSaved();
  const first = studio.panel.locator(".version", { hasText: "First seen" });
  await expect(first).toContainText("8 keys");
  await first.click();
  await expect(studio.save).toHaveText(/^Save 8 keys/);
});

test("what the firmware refuses is explained", async ({ page, studio }) => {
  await studio.open("corne");
  await studio.choose(17);
  await studio.panel.getByRole("button", { name: "F-keys" }).click();
  await studio.tile("F13").click();
  if (await studio.save.isEnabled()) await studio.save.click();
  await expect(async () => {
    const says = await page.locator(".snack-place, .board").allInnerTexts();
    expect(says.join()).toMatch(/CONFIG|F13/);
  }).toPass();
});

test("lights have their own controls", async ({ page, studio }) => {
  await studio.open("tkl");
  await expect(page.locator(".board .key")).toHaveCount(87);
  await studio.choose(30);
  await studio.family("Light");
  await studio.panel
    .locator("section", { hasText: /underglow/i })
    .locator(".tile")
    .last()
    .click();
  await expect(studio.code).toContainText("&rgb_ug RGB_");
  await studio.panel.locator(".range input").first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(studio.code).toContainText("&bl BL_SET");
});

test("the light lies right under what is chosen", async ({ page, studio }) => {
  /** How far each light is from the nearest chosen thing in its group. */
  const off = () =>
    page.locator(".pill:visible").evaluateAll((pills) =>
      pills.map((pill) => {
        const at = pill.getBoundingClientRect();
        const chosen = pill.parentElement!.querySelectorAll(
          "[data-open], [aria-selected=true], [aria-checked=true], [aria-pressed=true]",
        );
        return Math.min(
          ...[...chosen].map((element) => {
            const box = element.getBoundingClientRect();
            return Math.round(
              Math.hypot(box.x - at.x, box.y - at.y) +
                Math.abs(box.width - at.width),
            );
          }),
        );
      }),
    );
  await expect.poll(off).toEqual([0, 0]);
  await page.locator(".layer", { hasText: "Symbol" }).click();
  await expect.poll(off).toEqual([0, 0]);
  await studio.choose(F);
  await studio.way("Tap and hold");
  await expect.poll(async () => new Set(await off())).toEqual(new Set([0]));
});

test("tips come with the keyboard as well", async ({ page, studio }) => {
  await studio.choose(F);
  await studio.way("Press");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".tip")).toBeVisible();
});
