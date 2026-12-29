// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ARROWS } from "./fixtures/arrows.ts";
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
    await studio.button("Take it").click();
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
