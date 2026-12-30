// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ARROWS } from "./fixtures/arrows.ts";
import { answerLike } from "./fixtures/chatbot.ts";
import { expect, test, type Studio } from "./parts.ts";

const openAsk = (studio: Studio) => studio.page.locator(".ask").click();

test.describe("an answer pasted from any chat", () => {
  test.beforeEach(async ({ studio }) => {
    await studio.open("corne");
    await openAsk(studio);
    await expect(studio.panel).toContainText("Connect your chatbot");
  });
  const paste = (studio: Studio, text: string) =>
    studio.panel.getByLabel("Paste the answer").fill(text);

  test("is shown, and changes nothing until it is taken", async ({
    page,
    studio,
  }) => {
    await paste(studio, `Here it is:\n\`\`\`json\n${JSON.stringify(ARROWS)}`);
    await expect(page.locator(".board .key[data-changed]")).toHaveCount(4);
    await expect(page.locator(".layer[data-open]")).toContainText("Lower");
    await expect(studio.save).toHaveText(/^All saved/);
    await studio.decide("Take it");
    await expect(studio.save).toHaveText(/^Save 4 keys/);
    await studio.undo();
    await studio.isSaved();
  });

  test("with mistakes is not shown, and says what is wrong", async ({
    studio,
  }) => {
    const keys = [
      { layer: 1, key: 99, binding: "&kp LEFT" },
      { layer: 7, key: 1, binding: "&kp A" },
      { layer: 1, key: 19, binding: "&kp NOPE" },
    ];
    await paste(studio, JSON.stringify({ title: "Wrong", keys }));
    const problem = studio.panel.locator("[data-problem]");
    await expect(problem).toContainText("no such key");
    await expect(problem).toContainText("no layer 7");
    await expect(problem).toContainText("cannot read");
    await studio.isSaved();
  });

  test("without a proposal says how to ask for one", async ({ studio }) => {
    await paste(studio, "Sure! Arrows are great on the home row.");
    await expect(studio.panel).toContainText("There is no proposal in it");
  });
});

/*
 * A chatbot in the panel. A stand-in answers, with the same tools a real one has.
 * What matters is what people see: what would change, and how things stand.
 */
test.describe("a chatbot in the panel", () => {
  const ask = async (studio: Studio, wish: string) => {
    const line = studio.panel.getByLabel("What should your keyboard do?");
    await line.fill(wish);
    await line.press("Enter");
  };
  const standing = (studio: Studio) =>
    studio.panel.locator(".offer-standing").last();
  const count = (studio: Studio, layer: string) =>
    studio.layer(layer).locator(".layer-count");

  test.beforeEach(async ({ page, studio }) => {
    await page.addInitScript(answerLike);
    await studio.open("wafer");
    await openAsk(studio);
    await studio.panel.getByText("Claude, signed in as you").click();
  });

  test("shows what would change, where, and before and after", async ({
    page,
    studio,
  }) => {
    await ask(studio, "arrows");
    await expect(studio.island).toContainText("Arrows and Shift");
    // It named seven. The four arrows are on Number already.
    await expect(studio.island).toContainText("3 keys on 2 layers");
    await expect(count(studio, "Number")).toHaveText("2");
    await expect(count(studio, "Base")).toHaveText("1");
    await expect(studio.layer("Number")).toHaveAttribute("data-open", "");
    await expect(page.locator(".board .key[data-changed]")).toHaveCount(2);
    await expect(standing(studio)).toHaveText("Waits for you");
    await expect(studio.panel.locator(".offer-keys > button")).toHaveCount(3);

    await studio.panel.locator(".offer-layer", { hasText: "Base" }).click();
    await expect(studio.layer("Base")).toHaveAttribute("data-open", "");
    await expect(studio.face(4)).toHaveText("TShift");
    await studio.island.getByRole("radio", { name: "Before" }).click();
    await expect(studio.face(4)).toHaveText("T");
    await studio.island.getByRole("radio", { name: "After" }).click();
    await expect(studio.face(4)).toHaveText("TShift");
    await studio.isSaved();
  });

  test("says how things stand after every step", async ({ studio }) => {
    await ask(studio, "arrows");
    await studio.decide("Take it");
    await expect(standing(studio)).toHaveText("Not saved yet");
    await expect(studio.island).toContainText("Not saved yet");
    await studio.save.click();
    await expect(standing(studio)).toHaveText("Saved");
    await studio.page.locator(".top").getByLabel("Undo").click();
    await expect(standing(studio)).toHaveText("Taken back");
    await studio.page.locator(".top").getByLabel("Redo").click();
    await expect(standing(studio)).toHaveText("Saved");
  });

  test("one step takes all of it back, and it can be shown again", async ({
    studio,
  }) => {
    await ask(studio, "arrows");
    await studio.decide("Take it");
    await expect(studio.save).toHaveText(/^Save 3 keys/);
    await studio.decide("Undo");
    await studio.isSaved();
    await expect(standing(studio)).toHaveText("Not taken");
    await studio.decide("Show again");
    await expect(standing(studio)).toHaveText("Waits for you");
    await studio.decide("Leave it");
    await expect(standing(studio)).toHaveText("Not taken");
    await studio.isSaved();
  });

  test("a new layer is on the board before it is there", async ({
    page,
    studio,
  }) => {
    await ask(studio, "figma");
    await expect(studio.layer("Figma")).toHaveAttribute("data-open", "");
    await expect(page.locator(".board .key[data-changed]")).toHaveCount(4);
    await expect(studio.key(32), "the key that opens it").toHaveAttribute(
      "data-via",
      "",
    );
    await studio.decide("Take it");
    await expect(studio.layers.locator(".layer")).toHaveCount(5);
    await expect(studio.layer("Figma")).toHaveAttribute("data-open", "");
    await expect(standing(studio)).toHaveText("Not saved yet");
    await studio.decide("Undo");
    await expect(studio.layers.locator(".layer")).toHaveCount(4);
    await expect(studio.changedKeys).toHaveCount(0);
  });

  test("it waits while you do something else, and a newer one replaces it", async ({
    studio,
  }) => {
    await ask(studio, "arrows");
    await expect(standing(studio)).toHaveText("Waits for you");
    await studio.choose(20);
    await expect(studio.island).toContainText("Arrows and Shift");
    await studio.decide("Show");
    await expect(standing(studio)).toHaveText("Waits for you");
    await ask(studio, "figma");
    await expect(studio.island).toContainText("A layer for Figma");
    await expect(studio.panel.locator(".offer-standing").first()).toHaveText(
      "Replaced",
    );
  });

  test("what is there already is shown, not proposed", async ({
    page,
    studio,
  }) => {
    await ask(studio, "same");
    await expect(studio.panel).toContainText("That is there already.");
    await expect(page.locator(".board .key[data-lit]")).toHaveCount(2);
    await expect(studio.panel.locator(".offer")).toHaveCount(0);
    await expect(studio.island).toHaveCount(0);
  });
});
