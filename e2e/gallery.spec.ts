// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* The layouts of other people, and how one of them gets onto a keyboard. */
import { expect, test } from "./parts.ts";

test("from the start screen to a layout that is open in Studio", async ({
  gallery,
  page,
  studio,
}) => {
  await page.goto("");
  await page.getByRole("button", { name: /^How others/ }).click();
  await expect(gallery.names.first()).toBeVisible();
  const all = await gallery.names.count();
  expect(all).toBeGreaterThan(150);

  await gallery.filter("Colemak-DH");
  await gallery.filter("42");
  const some = await gallery.names.count();
  expect(some).toBeGreaterThan(2);
  expect(some).toBeLessThan(all);
  await expect(gallery.root.locator(".g-tools .input span")).toHaveText(
    `${some}`,
  );

  // Pointing shows the name and the first layer, a click all of them.
  await gallery.names.nth(1).hover();
  const by = (await gallery.names.nth(1).locator("b").textContent())!;
  await expect(gallery.title).toHaveText(by);
  await expect(gallery.root.locator(".g-board")).toHaveCount(1);
  await gallery.names.nth(1).click();
  await expect(gallery.root.locator(".g-facts")).toContainText("Colemak-DH");
  const layers = await gallery.root.locator(".g-layers > li").count();
  expect(layers).toBeGreaterThan(1);
  await gallery.root.locator(".g-board g[transform]").nth(1).hover();
  await expect(gallery.root.locator(".g-layers code").first()).toHaveText(
    /^&\w+/,
  );

  await gallery.root.getByRole("button", { name: "Open in Studio" }).click();
  await expect(page.locator(".board .key")).toHaveCount(42);
  await expect(studio.layers.locator(".layer")).toHaveCount(layers);
  // The F of Colemak is where E is on a keyboard with QWERTY.
  await expect(studio.face(3)).toContainText("F");
  await studio.isSaved();
  await expect(page).not.toHaveURL(/layouts/);
});

test("the most popular come first, or they stand by name", async ({
  gallery,
  page,
}) => {
  await page.goto("?layouts");
  const stars = async () =>
    (await gallery.names.locator("span:last-child").allTextContents()).map(
      Number,
    );
  await expect(gallery.names.first()).toBeVisible();
  const popular = await stars();
  expect(popular[0]).toBeGreaterThan(50);
  expect(popular).toEqual([...popular].sort((left, right) => right - left));
  await gallery.root.getByRole("radio", { name: "A to Z" }).click();
  const names = await gallery.names.locator("b").allTextContents();
  expect(names).toEqual(
    [...names].sort((left, right) => left.localeCompare(right)),
  );
});

test("a layout for a larger keyboard goes onto a small one and off again", async ({
  gallery,
  page,
  studio,
}) => {
  await studio.open("cradio");
  const before = await studio.layers.locator(".layer").allTextContents();
  await studio.panel.locator(".others").click();
  await expect(gallery.sheet).toBeVisible();
  // The editor behind it cannot be reached.
  await expect(page.locator("main")).toHaveAttribute("inert");
  await gallery.search.fill("akitaonrails");
  await gallery.names.first().click();

  // Their 42 keys are there first, then 34 of them travel to the own ones.
  const board = gallery.root.locator(".travel");
  await expect(board).toHaveAttribute("data-here");
  await expect(gallery.which("Yours")).toBeChecked();

  // Shift had its own key. Now it is held on the home row, and that can be refused.
  const shift = gallery.root.getByRole("checkbox", { name: /^Shift/ });
  await expect(shift).toContainText("Hold F or J");
  const place = page.getByRole("group", { name: "No place on your keyboard" });
  await expect(place).toHaveCount(0);
  await shift.click();
  await expect(shift).not.toBeChecked();
  await expect(place.getByRole("button", { name: /Shift/ })).toBeVisible();
  await shift.click();
  await expect(place).toHaveCount(0);

  // What this firmware cannot do is named, with the reason and where it was.
  const missing = page.getByRole("group", { name: "Not in your firmware" });
  await missing.getByRole("button").first().hover();
  await expect(gallery.which("Theirs")).toBeChecked();
  await expect(page.locator(".tip")).toContainText("on raise.");
  await page.mouse.move(2, 2);
  await expect(gallery.which("Yours")).toBeChecked();

  await gallery.root.getByRole("button", { name: /^Put it on/ }).click();
  await expect(gallery.sheet).toHaveCount(0);
  await expect(studio.island).toContainText("Layout by akitaonrails");
  await expect(studio.island).toContainText("Not saved yet");
  await expect(studio.face(13)).toContainText("Shift");
  await expect(studio.layer("raise")).toBeVisible();
  await studio.decide("Undo");
  await expect(studio.changedKeys).toHaveCount(0);
  await expect(studio.layers.locator(".layer")).toHaveText(before);
});

test("only some layers, on the own first one", async ({ gallery, studio }) => {
  await studio.open("corne");
  const count = await studio.layers.locator(".layer").count();
  const base = await studio.key(1).getAttribute("aria-label");
  await studio.panel.locator(".others").click();
  await gallery.search.fill("rayduck");
  await gallery.names.first().click();
  const layers = gallery.root.getByRole("group", { name: "Layers" });
  const all = layers.getByRole("checkbox");
  const total = await all.count();
  for (let index = 0; index < total; index++) {
    if (index === 1) continue;
    const layer = all.nth(index);
    if ((await layer.getAttribute("aria-checked")) === "true") {
      await layer.click();
    }
  }
  await gallery.root.getByRole("button", { name: /^Put it on/ }).click();
  await expect(studio.layers.locator(".layer")).toHaveCount(count + 1);
  await studio.layers.locator(".layer").first().click();
  await expect(studio.key(1)).toHaveAttribute("aria-label", base!);
});

test("the gallery with the keyboard alone", async ({ gallery, page }) => {
  await page.goto("?layouts");
  await gallery.names.first().focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(gallery.names.nth(2)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    gallery.root.getByRole("button", { name: "All layouts" }),
  ).toBeFocused();
  await expect(page).toHaveURL(/layouts=\w+/);
  await page.keyboard.press("Escape");
  await expect(gallery.names.nth(2)).toBeFocused();

  await gallery.search.fill("nobody has this");
  await expect(gallery.names).toHaveCount(0);
  await gallery.root.getByRole("button", { name: "Show all" }).click();
  await expect(gallery.names).not.toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".hello")).toBeVisible();
});

test("keys do nothing to the keyboard while the gallery is open", async ({
  gallery,
  page,
  studio,
}) => {
  await studio.open("corne");
  await studio.choose(1);
  await page.keyboard.press("Escape");
  await studio.panel.locator(".others").click();
  await expect(gallery.names.first()).toBeVisible();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Control+d");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(gallery.sheet).toHaveCount(0);
  await studio.isSaved();
});

test("a link to one layout", async ({ gallery, page }) => {
  await page.goto("?layouts");
  const name = (await gallery.names.nth(7).locator("b").textContent())!;
  await page.goto(`?layouts=${name}`);
  await expect(gallery.title).toHaveText(name);
  await expect(gallery.root.locator(".g-layers > li").first()).toBeVisible();
  // It fills the line and stays inside.
  await expect
    .poll(() =>
      gallery.title.evaluate(
        (title) =>
          title.firstElementChild!.getBoundingClientRect().width /
          title.clientWidth,
      ),
    )
    .toBeCloseTo(1, 1);
  await expect(
    gallery.root.getByRole("link", { name: new RegExp(`^${name}/`) }),
  ).toHaveAttribute("href", /^https:\/\/github\.com\/.+\.keymap$/);
});

test("one bar for everything that scrolls", async ({ gallery, page }) => {
  await page.goto("?layouts");
  const bar = page.locator('.scroll-thumb[data-axis="y"]');
  await page.mouse.move(2, 2);
  await expect(bar).not.toHaveAttribute("data-on");
  await gallery.names.nth(2).hover();
  await expect(bar).toHaveAttribute("data-on");

  const list = gallery.root.locator(".g-scroll");
  const { height, width, x, y } = (await bar.boundingBox())!;
  await page.mouse.move(x + width - 3, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width - 3, y + height / 2 + 5000);
  await expect(bar.locator(".film")).toBeVisible();
  await page.mouse.up();
  await expect(bar.locator(".film")).toHaveCount(0);
  const { end, now } = await list.evaluate((it) => ({
    end: it.scrollHeight - it.clientHeight,
    now: it.scrollTop,
  }));
  expect(now).toBeGreaterThan(end - 2);

  // It stays inside of what it belongs to.
  const at = (await bar.boundingBox())!;
  const box = (await list.boundingBox())!;
  expect(at.y + at.height).toBeLessThanOrEqual(box.y + box.height);
});
