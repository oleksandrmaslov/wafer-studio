// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* Contrast, names and roles on every screen, in the light and in the dark. */
import AxeBuilder from "@axe-core/playwright";
import { repository } from "./fixtures/github.ts";
import { expect, test, type Studio } from "./parts.ts";

const WALKS: [name: string, walk: (studio: Studio) => Promise<unknown>][] = [
  ["layers", async () => undefined],
  ["a new layer", (studio) => studio.startLayer("Arrows")],
  ["a key", (studio) => studio.choose(13)],
  ["the timing of a hold", (studio) => studio.tuning()],
  ["firmware", (studio) => studio.room("Firmware")],
  ["changes", (studio) => studio.room("Changes")],
  ["the keyboard", (studio) => studio.page.locator(".name").click()],
  ["ask", (studio) => studio.page.locator(".ask").click()],
];

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });

    test("start", async ({ page }) => {
      await page.goto("");
      await expect(page.locator(".wall li").first()).toBeVisible();
      await check(page);
    });
    for (const address of ["download.html", "404.html"]) {
      test(address, async ({ page }) => {
        await page.goto(address);
        await expect(page.locator(".hello-way").first()).toBeVisible();
        await check(page);
      });
    }
    test("the layouts of others", async ({ gallery, page }) => {
      await page.goto("?layouts");
      await gallery.names.nth(3).hover();
      await page.waitForTimeout(500);
      await check(page);
      await gallery.names.nth(3).click();
      await page.waitForTimeout(500);
      await check(page);
    });
    test("adding a layout", async ({ gallery, page }) => {
      await repository(page, "http://127.0.0.1:4611", "ada/zmk-config");
      await page.goto("?layouts");
      await gallery.root.getByRole("button", { name: "Add a layout" }).click();
      const field = page.getByLabel("Repository on GitHub");
      await field.fill("nobody/nothing");
      await field.press("Enter");
      await expect(gallery.root.getByRole("alert")).toBeVisible();
      await check(page);
      await field.fill("ada/zmk-config");
      await field.press("Enter");
      await expect(page.getByLabel("Name in the gallery")).toBeVisible();
      await page.waitForTimeout(500);
      await check(page);
    });
    test("a layout for the own keyboard", async ({ gallery, page, studio }) => {
      await studio.open("cradio");
      await studio.panel.locator(".others").click();
      await page.waitForTimeout(900);
      await check(page);
      await gallery.search.fill("akitaonrails");
      await gallery.names.first().click();
      await page.waitForTimeout(1600);
      await check(page);
    });
    for (const [name, walk] of WALKS) {
      test(name, async ({ page, studio }) => {
        await studio.open("wafer");
        await walk(studio);
        // Until nothing fades any more.
        await page.waitForTimeout(500);
        await check(page);
      });
    }
  });
}

async function check(page: Studio["page"]) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    // While something new is shown the other keys step back on purpose. They come
    // forward again when it is taken or left.
    .exclude("[data-preview] .key:not([data-changed], [data-via])")
    .analyze();
  // A key says "Tab, hold for Number" and shows the two words above each other.
  const isKey = (html: string) => html.includes("data-key=");
  const real = violations
    .map((violation) => ({
      ...violation,
      nodes: violation.nodes.filter(
        ({ html }) =>
          violation.id !== "label-content-name-mismatch" || !isKey(html),
      ),
    }))
    .filter(({ nodes }) => nodes.length > 0);
  const found = real.map(
    ({ help, id, nodes }) =>
      `${id}: ${help}\n${nodes
        .slice(0, 5)
        .map(({ failureSummary, html }) => `   ${html}\n   ${failureSummary}`)
        .join("\n")}`,
  );
  expect(found, found.join("\n\n")).toEqual([]);
}

test("the whole way with the keyboard", async ({ page, studio }) => {
  await studio.open("wafer");
  const focused = page.locator(".board .key:focus");
  await studio.key(13).focus();
  await page.keyboard.press("ArrowRight");
  await expect(focused).toHaveAttribute("aria-label", "Key 15: G");
  await expect(studio.panel.locator(".families")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(focused).toHaveAttribute("aria-label", "Key 25: B");
  await page.keyboard.press("Escape");
  await expect(studio.panel.locator(".rooms")).toBeVisible();
});
