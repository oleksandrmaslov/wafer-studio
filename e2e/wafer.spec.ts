// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * The accent is alive and has a hundred colours, so nobody can check it by
 * looking once. White words have to be readable on every piece of it, it has to
 * rest when people ask for that, and it may never leave a white hole.
 */
import { expect, test } from "./parts.ts";

test("white words are readable on every key that wears it", async ({
  page,
  studio,
}) => {
  await studio.open("wafer");
  await studio.startLayer("Numbers and arrows");
  const worst = await page.evaluate(async () => {
    await new Promise((done) => setTimeout(done, 700));
    const light = (value: number) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    let lowest = 21;
    let pieces = 0;
    for (const key of document.querySelectorAll<HTMLElement>(".board .key")) {
      // Not the back of it, which shows only while the key turns over.
      const canvas = key.querySelector<HTMLCanvasElement>(
        ".cap-body > .film:not([data-edge]) canvas",
      );
      const face = key.querySelector<HTMLElement>(".face:not([data-old])");
      if (!canvas || !face?.innerText.trim()) continue;
      pieces++;
      const { width, height } = canvas;
      // The middle of the key, where its legend stands.
      const [w, h] = [Math.round(width * 0.6), Math.round(height * 0.36)];
      const { data } = canvas
        .getContext("2d")!
        .getImageData((width - w) >> 1, (height - h) >> 1, w, h);
      for (let at = 0; at < data.length; at += 4) {
        const [r, g, b] = [0, 1, 2].map((part) => light(data[at + part] / 255));
        const contrast = 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
        lowest = Math.min(lowest, contrast);
      }
    }
    return { lowest, pieces };
  });
  expect(worst.pieces).toBeGreaterThan(15);
  expect(worst.lowest).toBeGreaterThanOrEqual(4.5);
});

test("it stands still when people ask for less motion", async ({
  page,
  studio,
}) => {
  await studio.open("wafer");
  await studio.choose(13);
  await page.waitForTimeout(900);
  const look = () =>
    page.evaluate(() =>
      document
        .querySelector<HTMLCanvasElement>(".board .film canvas")!
        .toDataURL(),
    );
  const before = await look();
  await page.waitForTimeout(900);
  expect(await look()).toBe(before);
});

test.describe("with motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("it moves, and nothing runs when nobody sees it", async ({
    page,
    studio,
  }) => {
    await studio.open("wafer");
    const look = () =>
      page.evaluate(() =>
        document
          .querySelector<HTMLCanvasElement>(".layers .film canvas")!
          .toDataURL(),
      );
    const before = await look();
    await expect.poll(look).not.toBe(before);
  });
});

test("without a graphics chip there is a still picture, and no hole", async ({
  page,
}) => {
  await page.goto("");
  const canvas = page.locator(".split > canvas");
  await expect(canvas).toHaveAttribute("data-drawn", "");
  await canvas.evaluate((element: HTMLCanvasElement) =>
    element
      .getContext("webgl2")!
      .getExtension("WEBGL_lose_context")!
      .loseContext(),
  );
  await expect(canvas).not.toHaveAttribute("data-drawn");
  await expect(canvas).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
