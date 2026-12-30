// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  expect,
  test as base,
  type Locator,
  type Page,
} from "@playwright/test";

import { standInForGitHub } from "./fixtures/github.ts";

/** Studio, the way a person sees it: a board, layers above it, a panel. */
export class Studio {
  readonly panel: Locator;
  readonly layers: Locator;
  readonly save: Locator;
  readonly message: Locator;
  /** Under the board: where things stand with a chatbot. */
  readonly island: Locator;
  /** Everything the page complained about. Every test ends with none. */
  readonly errors: string[] = [];

  constructor(readonly page: Page) {
    this.panel = page.locator(".dock");
    this.layers = page.locator(".layers");
    this.save = page.locator(".save");
    this.message = page.locator(".snack-place");
    this.island = page.locator(".island");
    page.on("pageerror", (error) => this.errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      // Signs of other chatbots, and answers of the stand-ins that are no error.
      if (/Failed to load resource|ERR_/.test(message.text())) return;
      this.errors.push(message.text());
    });
  }

  /** Opens one of the demo keyboards. */
  async open(board = "corne", query = "") {
    await this.page.goto(`?demo=${board}${query}`);
    await expect(this.key(0)).toBeVisible();
  }

  key = (position: number) =>
    this.page.locator(`.board [data-key="${position}"]`);
  /** What the key says. While it turns over it has two faces. */
  face = (position: number) =>
    this.key(position).locator(".face:not([data-old])");
  /** What ZMK calls what the chosen key does. */
  get code() {
    return this.panel.locator(".head code");
  }
  get changedKeys() {
    return this.page.locator("main:not([data-preview]) .key[data-changed]");
  }
  layer = (name: string) => this.layers.locator(".layer", { hasText: name });
  button = (name: string | RegExp) => this.panel.getByRole("button", { name });
  tile = (name: string) => this.panel.locator(`.tile[aria-label="${name}"]`);

  /** What kind of thing the key does, and how. */
  family = (name: string) =>
    this.panel.locator(".families").getByRole("tab", { name }).click();
  way = (name: string) =>
    this.panel.locator(".ways").getByRole("radio", { name }).click();
  room = (name: "Layers" | "Firmware" | "Changes") =>
    this.panel.locator(".rooms").getByRole("tab", { name }).click();

  async choose(position: number) {
    await this.key(position).click();
    await expect(this.panel.locator(".families")).toBeVisible();
  }
  /** Decides about what a chatbot proposed. */
  decide = (what: "Take it" | "Leave it" | "Show" | "Show again" | "Undo") =>
    this.island.getByRole("button", { name: what }).click();
  async undo(times = 1) {
    for (let time = 0; time < times; time++) {
      await this.page.keyboard.press("Control+z");
    }
  }
  async isSaved() {
    await expect(this.save).toHaveText(/^All saved/);
    await expect(this.changedKeys).toHaveCount(0);
  }
  /** Opens the page of a ready-made layer. */
  /** Shift on the F of the WAFER, and how it is told from an F. */
  async tuning() {
    await this.choose(13);
    await this.way("Tap and hold");
    await this.panel.locator(".hands .tile").first().click();
    await this.button("Fine tuning").click();
  }
  async startLayer(title: string) {
    await this.panel
      .locator(".purposes button")
      .filter({ has: this.page.getByText(title, { exact: true }) })
      .click();
    await expect(this.panel.locator(".new-layer")).toBeVisible();
  }
  /** Clicks something and reads the file that comes. */
  async download(click: () => Promise<void>) {
    const waiting = this.page.waitForEvent("download");
    await click();
    const file = await waiting;
    const { readFile } = await import("node:fs/promises");
    return {
      name: file.suggestedFilename(),
      text: await readFile(await file.path(), "utf8"),
    };
  }
}

/** The layouts of other people. */
export class Gallery {
  readonly root: Locator;
  readonly names: Locator;
  readonly search: Locator;
  /** Whose it is, or what this is. */
  readonly title: Locator;
  /** Over the editor. */
  readonly sheet: Locator;

  constructor(page: Page) {
    this.sheet = page.getByRole("dialog", { name: "Layouts by other people" });
    this.root = page.locator(".gallery");
    this.names = this.root.locator(".g-names button");
    this.search = this.root.getByRole("searchbox");
    this.title = this.root.getByRole("heading", { level: 1 });
  }

  which = (name: "Theirs" | "Yours") =>
    this.root.getByRole("radio", { name, exact: true });
  filter = (name: string) =>
    this.root
      .locator(".g-filters")
      .getByRole("button", { name, exact: true })
      .click();
}

export const test = base.extend<{ gallery: Gallery; studio: Studio }>({
  page: async ({ page }, use) => {
    await standInForGitHub(page);
    await use(page);
  },
  gallery: async ({ page }, use) => use(new Gallery(page)),
  studio: async ({ page }, use) => {
    const studio = new Studio(page);
    await use(studio);
    expect(studio.errors, "errors in the page").toEqual([]);
  },
});
export { expect };
