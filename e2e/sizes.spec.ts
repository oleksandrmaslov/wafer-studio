// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* Nothing sticks out, from a phone to a large screen. */
import { expect, test } from "./parts.ts";

const SIZES = [
  [390, 844, "corne"],
  [768, 1024, "lily58"],
  [1024, 768, "glove80"],
  [1180, 760, "tkl"],
  [1920, 1080, "sofle"],
] as const;

for (const [width, height, board] of SIZES) {
  test(`${width} × ${height}`, async ({ gallery, page, studio }) => {
    await page.setViewportSize({ width, height });
    const sticksOut = () =>
      page.evaluate(() => {
        const { scrollHeight, scrollWidth } = document.documentElement;
        const wide = [...document.querySelectorAll<HTMLElement>(".dock *")]
          .filter((element) => {
            const dock = element.closest(".dock")!.getBoundingClientRect();
            const box = element.getBoundingClientRect();
            const isHidden =
              !element.checkVisibility() || element.closest("svg, .tip, .film");
            return !isHidden && box.width > 0 && box.right > dock.right + 1;
          })
          .map((element) => element.outerHTML.slice(0, 120));
        return {
          page: scrollWidth > innerWidth || scrollHeight > innerHeight,
          wide,
        };
      });
    const fits = { page: false, wide: [] };

    await page.goto("");
    await expect(page.locator(".wall li").first()).toBeVisible();
    const hello = page.locator(".hello");
    expect(
      await hello.evaluate((it) => it.scrollWidth > it.clientWidth),
      "the start screen",
    ).toBe(false);

    await page.goto("?layouts");
    await gallery.names.nth(1).click();
    await expect(gallery.root.locator(".g-layers > li").first()).toBeVisible();
    for (const part of [".gallery", ".g-side", ".g-block"]) {
      expect(
        await page
          .locator(part)
          .evaluate((it) => it.scrollWidth > it.clientWidth),
        `${part} of the gallery`,
      ).toBe(false);
    }

    await studio.open(board);
    await expect.poll(sticksOut, "layers").toEqual(fits);
    await studio.panel.locator(".others").click();
    await gallery.names.nth(1).click();
    await expect(gallery.root.locator(".travel")).toHaveAttribute("data-here");
    for (const part of [".over-sheet", ".g-plan", ".g-plan > .g-scroll"]) {
      expect(
        await page
          .locator(part)
          .evaluate((it) => it.scrollWidth > it.clientWidth),
        `${part} of the sheet`,
      ).toBe(false);
    }
    await page.getByRole("button", { name: "Close" }).click();
    await expect(gallery.sheet).toHaveCount(0);
    await studio.choose(10);
    await expect.poll(sticksOut, "a key").toEqual(fits);
    await page.keyboard.press("Escape");
    await studio.room("Firmware");
    await expect.poll(sticksOut, "firmware").toEqual(fits);
    await page.locator(".name").click();
    await expect.poll(sticksOut, "the keyboard").toEqual(fits);
  });
}
