// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "./parts.ts";

const MACRO = `#define NAV 1

/ {
    macros {
        hi: hi {
            compatible = "zmk,behavior-macro";
            display-name = "Say hi";
            #binding-cells = <0>;
            bindings = <&kp H &kp I>;
        };
    };
};

`;

test.beforeEach(async ({ page, studio }) => {
  await studio.open("corne");
  await page.locator(".code-open").click();
  await expect(page.locator(".code-line").nth(30)).toBeAttached();
});

test("every key in the code is the key on the board", async ({
  page,
  studio,
}) => {
  await expect(page.locator("[data-spot]")).toHaveCount(3 * 42);
  await page.locator('[data-spot="0:15"]').hover();
  await expect(page.locator(".board .key[data-over]")).toHaveAttribute(
    "data-key",
    "15",
  );
  await studio.key(20).hover();
  await expect(page.locator(".code-key[data-over]")).toHaveAttribute(
    "data-spot",
    "0:20",
  );
  await page.locator('[data-spot="0:3"]').click();
  await expect(studio.key(3)).toHaveAttribute("data-selected", "");
});

test("code written by hand: checked, shown, taken, kept", async ({
  page,
  studio,
}) => {
  const view = page.locator(".codeview");
  const draft = page.locator(".code-draft");
  const show = view.getByRole("button", { name: "Show on the board" });
  await view.getByRole("button", { name: "Write in it" }).click();
  const text = await draft.inputValue();
  await draft.fill(
    text.replace('compatible = "zmk,keymap";', 'compatible = "zmk,keymap"'),
  );
  await show.click();
  await expect(page.locator(".code-problem")).toContainText("a ; is missing");

  await draft.fill(
    text
      .replace("/ {\n    keymap {", `${MACRO}/ {\n    keymap {`)
      .replace(/&kp ESC\s/, "&hi     ")
      .replace("&kp Q ", "&kp X "),
  );
  await show.click();
  await expect(page.locator(".board .key[data-changed]")).toHaveCount(2);
  await expect(studio.save, "nothing is taken yet").toHaveText(/^All saved/);
  await page.locator(".code-take").click();
  // One of them the firmware can do now, the other one waits for the next.
  await expect(studio.save).toHaveText(/^Save 1 key/);
  const waiting = page.locator(".board .key[data-later]");
  await expect(waiting).toHaveCount(1);
  await expect(waiting).toHaveAttribute("title", /Later: Say hi/);

  const file = await studio.download(() =>
    page.locator(".code-next button").click(),
  );
  expect(file.text).toContain("#define NAV 1");
  expect(file.text).toMatch(/&hi\b/);
  expect(file.text).toContain("&kp X");

  await page.reload();
  await expect(studio.key(0)).toBeVisible();
  await page.locator(".code-open").click();
  await expect(page.locator(".code-lines")).toContainText("hi: hi");

  await view.getByRole("button", { name: "Undo the last code" }).click();
  await expect(waiting).toHaveCount(0);
  await expect(page.locator(".code-lines")).not.toContainText("hi: hi");
});

test("opening a file keeps what somebody wrote around the keys", async ({
  page,
  studio,
}) => {
  await page.locator(".code-open").click();
  await page.locator(".name").click();
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles("e2e/fixtures/zmk-config/config/corne.keymap");
  await expect(studio.message).toContainText("corne.keymap is on the board");
  await page.locator(".code-open").click();
  const code = page.locator(".code-lines");
  for (const part of ["do not lose them", "mail: mail", "both thumbs"])
    await expect(code).toContainText(part);
});
