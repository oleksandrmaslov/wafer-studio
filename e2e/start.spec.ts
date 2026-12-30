// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "./parts.ts";

test("the start screen says how to connect, or why not", async ({
  browserName,
  page,
}) => {
  await page.goto("");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Edit any keyboard that runs ZMK Studio.",
  );
  if (browserName !== "webkit") {
    await expect(
      page.getByRole("button", { name: "Connect by cable" }),
    ).toBeEnabled();
    return;
  }
  // No way to a keyboard from here, so it does not pretend.
  await expect(page.locator(".hello-say")).toContainText(
    "This browser can't reach a keyboard.",
  );
  await expect(
    page.getByRole("link", { name: "Get the desktop app" }),
  ).toBeVisible();
});

test("a demo keyboard opens from the start screen", async ({ page }) => {
  await page.goto("");
  await page.getByRole("button", { name: /^Corne/ }).click();
  await expect(page.locator(".board .key")).toHaveCount(42);
  await page.locator(".name").click();
  await page.getByRole("button", { name: "Connect mine" }).click();
  await expect(page.locator(".hello")).toBeVisible();
});

test("help for a keyboard that does not show up", async ({ page }) => {
  await page.goto("");
  const help = page.getByRole("button", {
    name: "My keyboard does not show up",
  });
  await help.click();
  await expect(page.locator("#hello-help li")).toHaveCount(3);
  await expect(page.locator("#hello-help")).toContainText("&studio_unlock");
  await help.click();
  await expect(page.locator("#hello-help")).toHaveCount(0);
});

test("the other pages of the site", async ({ page }) => {
  await page.goto("download.html");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Wafer Studio for the desktop",
  );
  await expect(
    page.getByRole("link", { name: /GitHub|Release/ }),
  ).toBeVisible();
  await page.goto("design.html");
  await expect(page.getByRole("heading").first()).toBeVisible();
});

test("a wrong address leads back, and its keys can be pressed", async ({
  page,
}) => {
  await page.goto("404.html");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "This page does not exist",
  );
  const down = page.locator(".hello-404 [data-down]");
  await page.keyboard.down("4");
  await expect(down).toHaveCount(2);
  await page.keyboard.up("4");
  await expect(down).toHaveCount(0);
  await page.getByRole("link", { name: "Open Wafer Studio" }).click();
  await expect(page.locator(".wall li").first()).toBeVisible();
});

test("inside another page it says what it cannot reach", async ({
  baseURL,
  page,
}) => {
  await page.setContent(
    `<iframe src="${baseURL}" style="width:1200px;height:800px"></iframe>`,
  );
  const inside = page.frameLocator("iframe");
  await expect(inside.locator(".hello-say")).toContainText(
    "This preview can't reach your keyboard.",
  );
  await expect(
    inside.getByRole("link", { name: "Open Wafer Studio" }),
  ).toHaveAttribute("target", "_blank");
  await inside.getByRole("button", { name: /^Corne/ }).click();
  await expect(inside.locator(".board .key")).toHaveCount(42);
});
