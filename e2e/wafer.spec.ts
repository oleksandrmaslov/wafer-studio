// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * The accent is alive and has a hundred colours, so nobody can check it by
 * looking once. White words have to be readable on every piece of it, it has to
 * rest when people ask for that, and it may never leave a white hole.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./parts.ts";

type Box = { x: number; y: number; width: number; height: number };

/** What is really on the screen there, in the browser's own colours. */
async function lookAt(page: Page, clip: Box) {
  const picture = await page.screenshot({ clip, animations: "allow" });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), {
      width: image.width,
      height: image.height,
    });
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, image.width, image.height).data];
  }, picture.toString("base64"));
}

test("white words are readable on every key that wears it", async ({
  page,
  studio,
}) => {
  await studio.open("wafer");
  await studio.startLayer("Numbers and arrows");
  await page.waitForTimeout(700);
  // Without the words, or they would count as a part of it.
  await page.addStyleTag({ content: ".v-lab .face { visibility: hidden }" });
  const boxes = await page
    .locator(".board .key[data-changed]")
    .evaluateAll((keys) =>
      keys.map((key) => {
        const { height, width, x, y } = key.getBoundingClientRect();
        // The middle of the key, where its legend stands.
        const [w, h] = [Math.round(width * 0.55), Math.round(height * 0.33)];
        return {
          x: Math.round(x + (width - w) / 2),
          y: Math.round(y + (height - h) / 2),
          width: w,
          height: h,
        };
      }),
    );
  expect(boxes.length).toBeGreaterThan(15);
  const light = (value: number) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  let lowest = 21;
  for (const box of boxes) {
    const data = await lookAt(page, box);
    for (let at = 0; at < data.length; at += 4) {
      const [r, g, b] = [0, 1, 2].map((part) => light(data[at + part] / 255));
      const contrast = 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
      lowest = Math.min(lowest, contrast);
    }
  }
  expect(lowest).toBeGreaterThanOrEqual(4.5);
});

test("it stands still when people ask for less motion", async ({
  page,
  studio,
}) => {
  await studio.open("wafer");
  await studio.choose(13);
  await page.waitForTimeout(900);
  const key = (await studio.key(13).boundingBox())!;
  const before = await lookAt(page, key);
  await page.waitForTimeout(900);
  expect(await lookAt(page, key)).toEqual(before);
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

  test("a key that turns over keeps its pattern and settles without a jump", async ({
    page,
    studio,
  }) => {
    await studio.open("wafer");
    await studio.choose(13);
    await page.waitForTimeout(800);
    /** How much each picture differs from the one before, while the key turns. */
    const steps = await page.evaluate(async () => {
      const light = document.querySelector<HTMLCanvasElement>(".board-light")!;
      const key = document
        .querySelector('.board [data-key="13"]')!
        .getBoundingClientRect();
      const all = light.getBoundingClientRect();
      const scale = light.width / all.width;
      const small = Object.assign(document.createElement("canvas"), {
        width: 24,
        height: 24,
      });
      const context = small.getContext("2d", { willReadFrequently: true })!;
      const pictures: { at: number; data: Uint8ClampedArray }[] = [];
      const start = performance.now();
      document.querySelector<HTMLElement>('.tile[aria-label="G"]')!.click();
      await new Promise<void>((done) => {
        const step = () => {
          const now = light.width / all.width || scale;
          context.clearRect(0, 0, 24, 24);
          context.drawImage(
            light,
            (key.x - all.x) * now,
            (key.y - all.y) * now,
            key.width * now,
            key.height * now,
            0,
            0,
            24,
            24,
          );
          const { data } = context.getImageData(0, 0, 24, 24);
          // Between two pictures there is nothing to copy.
          if (data.some((value) => value > 0)) {
            pictures.push({ at: performance.now() - start, data });
          }
          if (performance.now() - start < 1200) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
      return pictures.slice(1).map(({ at, data }, index) => {
        const before = pictures[index].data;
        const sum = data.reduce(
          (all_, value, place) => all_ + Math.abs(value - before[place]),
          0,
        );
        return { at, change: sum / data.length };
      });
    });
    const early = steps.filter(({ at }) => at < 400);
    const late = steps.filter(({ at }) => at > 560);
    expect(Math.max(...early.map(({ change }) => change))).toBeGreaterThan(5);
    expect(late.length).toBeGreaterThan(5);
    // The light is gone by then, and only the slow drift is left.
    expect(Math.max(...late.map(({ change }) => change))).toBeLessThan(8);
  });

  test("a whole layer turns over in one picture, not in one for each key", async ({
    page,
    studio,
  }) => {
    await page.addInitScript(() => {
      const count = { copies: 0, styles: 0 };
      Object.assign(window, { count });
      const { drawImage } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.drawImage = function (
        this: CanvasRenderingContext2D,
        ...input: unknown[]
      ) {
        count.copies += 1;
        return Reflect.apply(drawImage, this, input);
      } as typeof drawImage;
      const read = window.getComputedStyle;
      window.getComputedStyle = (...input) => {
        count.styles += 1;
        return read.apply(window, input);
      };
    });
    await studio.open("glove80");
    await page.waitForTimeout(800);
    const counted = () =>
      page.evaluate(() => ({
        ...(window as unknown as { count: { copies: number; styles: number } })
          .count,
      }));
    const before = await counted();
    await studio.layers.locator(".layer").nth(1).click();
    await page.waitForTimeout(1000);
    const after = await counted();
    // 80 keys. With a canvas for each it was more than a thousand copies and
    // almost four thousand styles.
    await expect(page.locator(".board canvas")).toHaveCount(1);
    expect(after.copies - before.copies).toBeLessThan(200);
    expect(after.styles - before.styles).toBeLessThan(400);
  });

  test("a keyboard on the start screen lights up, also when you turn around", async ({
    page,
  }) => {
    await page.goto("");
    const boards = page.locator(".wall-board");
    await boards.first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    const colour = async (index: number) => {
      const box = (await boards
        .nth(index)
        .locator(".wall-picture")
        .boundingBox())!;
      const data = await lookAt(page, box);
      let sum = 0;
      for (let at = 0; at < data.length; at += 4) {
        const part = data.slice(at, at + 3);
        sum += Math.max(...part) - Math.min(...part);
      }
      return sum / (data.length / 4);
    };
    expect(await colour(0)).toBeLessThan(4);
    await boards.nth(0).hover();
    await expect.poll(() => colour(0)).toBeGreaterThan(15);
    // Over to the next one and back before anything has finished.
    await boards.nth(1).hover();
    await boards.nth(0).hover();
    await expect.poll(() => colour(0)).toBeGreaterThan(15);
    await expect.poll(() => colour(1)).toBeLessThan(4);
    await page.mouse.move(5, 5);
    await expect.poll(() => colour(0)).toBeLessThan(4);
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
