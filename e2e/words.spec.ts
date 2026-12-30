// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * A name and a picture are enough, see "Words" in UX.md.
 *
 * People notice a generated interface by its words first: a subtitle under every
 * title, a sentence under every choice, slogans, labels in capitals. This walks
 * through every screen, reads what is there, and stops the build when it starts
 * to explain itself again.
 */
import { expect, test, type Studio } from "./parts.ts";

interface Line {
  text: string;
  tag: string;
  isCapitals: boolean;
  /** The name of something to press or to choose. */
  isName: boolean;
}

/** What stands on the screen, without the board, code and what people wrote. */
const read = (studio: Studio) =>
  studio.page.evaluate(() => {
    const lines: Line[] = [];
    const root = document.querySelector(".v-lab")!;
    const skip =
      ".board, .codeview, .hidden, svg, pre, code, textarea, .talk .said";
    for (const element of root.querySelectorAll<HTMLElement>("*")) {
      if (element.closest(skip) || !element.checkVisibility()) continue;
      const own = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join(" ")
        .trim();
      if (!own) continue;
      const style = getComputedStyle(element);
      lines.push({
        text: element.innerText.replace(/\s+/g, " ").trim(),
        tag: element.tagName.toLowerCase(),
        isCapitals: style.textTransform === "uppercase",
        isName:
          element.tagName !== "SMALL" &&
          Boolean(element.closest("button, a, label, [role=radio]")),
      });
    }
    return lines;
  }) as Promise<Line[]>;

/** Sentences next to controls that already have a name. */
const explaining = (lines: Line[]) =>
  lines.filter(
    ({ isName, tag, text }) =>
      !isName &&
      ["p", "small", "span", "li"].includes(tag) &&
      text.split(" ").length >= 5,
  );

/** What nobody says who has something to say. */
const HOLLOW =
  /\b(seamless|effortless|elevate|unleash|empower|supercharge|delve|cutting-edge|game-chang|revolutioni[sz]e|streamline|leverage|unlock the|at your fingertips|next level|robust|crucial|vibrant|showcase)/i;

type Walk = (studio: Studio) => Promise<unknown>;
const room = (name: "Firmware" | "Changes"): Walk => {
  return (studio) => studio.room(name);
};
const family = (name: string): Walk => {
  return async (studio) => {
    await studio.choose(13);
    await studio.family(name);
  };
};
const newLayer = (name: string): Walk => {
  return (studio) => studio.startLayer(name);
};
const build = (name: string): Walk => {
  return async (studio) => {
    await studio.room("Firmware");
    await studio.panel.locator(".w-starts button", { hasText: name }).click();
  };
};
const tuning: Walk = (studio) => studio.tuning();
const keyboard: Walk = (studio) => studio.page.locator(".name").click();
const ask: Walk = (studio) => studio.page.locator(".ask").click();

/** Every screen, and how many sentences it may have. Fewer is always fine. */
const SCREENS: [name: string, most: number, walk: Walk][] = [
  ["layers", 0, async () => undefined],
  ["new layer, arrows", 0, newLayer("Arrows")],
  ["new layer, symbols", 0, newLayer("Symbols")],
  ["new layer, mouse", 1, newLayer("Mouse")],
  // What it needs, said before anything is changed, and three situations.
  ["the timing of a hold", 5, tuning],
  ["new layer, second alphabet", 0, newLayer("Second alphabet")],
  ["a complete set", 1, (studio) => studio.panel.locator(".whole").click()],
  ["a key, type", 0, family("Type")],
  ["a key, layer", 0, family("Layer")],
  ["a key, mouse", 1, family("Mouse")],
  ["a key, connect", 0, family("Connect")],
  ["a key, light", 2, family("Light")],
  ["a key, system", 1, family("System")],
  ["a key, yours", 0, family("Yours")],
  ["firmware", 1, room("Firmware")],
  ["build, combo", 3, build("Two keys together")],
  ["build, macro", 1, build("A row of keys in one go")],
  ["build, tap dance", 2, build("One, two or three taps")],
  ["build, home row", 6, build("Shift and Ctrl on your letters")],
  ["build, conditional layers", 1, build("Two layers open a third")],
  ["build, sticky key", 1, build("Shift that waits")],
  ["changes", 1, room("Changes")],
  ["the keyboard", 1, keyboard],
  ["ask", 3, ask],
];

for (const [name, most, walk] of SCREENS) {
  test(`${name} does not explain itself`, async ({ studio }) => {
    await studio.open("wafer");
    await walk(studio);
    await studio.page.waitForTimeout(250);
    const lines = await read(studio);
    expect(lines.length, "the walk found the screen").toBeGreaterThan(5);

    const sentences = explaining(lines).map(({ text }) => text);
    expect(sentences.length, sentences.join("\n")).toBeLessThanOrEqual(most);
    for (const { isCapitals, text } of lines) {
      expect(text, "a hollow word").not.toMatch(HOLLOW);
      expect(text, "a dash that holds two sentences").not.toMatch(/\s—\s/);
      expect(text, "facts on a string").not.toMatch(/\s[·•|]\s/);
      expect(text, "an arrow for decoration").not.toMatch(/\w\s?[→⟶]$/);
      expect(text, "a picture instead of a word").not.toMatch(
        /\p{Emoji_Presentation}/u,
      );
      expect(isCapitals, `"${text}" in capitals`).toBe(false);
    }
  });
}

test("the start screen does not explain itself", async ({ page, studio }) => {
  await page.goto("");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const sentences = explaining(await read(studio)).map(({ text }) => text);
  // What Bluetooth needs, and that this is not an official ZMK project.
  expect(sentences.length, sentences.join("\n")).toBeLessThanOrEqual(2);
});

test("the gallery does not explain itself", async ({
  gallery,
  page,
  studio,
}) => {
  await page.goto("?layouts");
  await expect(gallery.names.first()).toBeVisible();
  expect(explaining(await read(studio))).toEqual([]);
  await gallery.names.first().click();
  await expect(gallery.root.locator(".g-layers > li").first()).toBeVisible();
  // Its licence, which has to stand next to it.
  expect(explaining(await read(studio)).length).toBeLessThanOrEqual(1);
});

test("a layout for the own keyboard does not explain itself", async ({
  gallery,
  studio,
}) => {
  await studio.open("cradio");
  await studio.panel.locator(".others").click();
  await gallery.search.fill("akitaonrails");
  await gallery.names.first().click();
  await expect(gallery.root.locator(".travel")).toHaveAttribute("data-here");
  expect(explaining(await read(studio))).toEqual([]);
});
