// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * What Studio talks to outside of the page: a chat app through the add-on, and
 * GitHub. The add-on is the real one. GitHub is a stand-in with the same rules,
 * see assistants/test/github.mjs.
 *
 * Both have fixed ports, so these run one after another.
 */
import { readFolder, startGitHub } from "../assistants/test/github.mjs";
import { Chat } from "../assistants/test/helpers.mjs";
import { ARROWS } from "./fixtures/arrows.ts";
import { DOORS } from "./fixtures/ports.ts";
import { expect, test, type Studio } from "./parts.ts";

test.describe.configure({ mode: "default" });

const GITHUB_PORT = 4611;
const CONFIG = "e2e/fixtures/zmk-config";
const KEYMAP = "config/corne.keymap";
const RUN = {
  id: 7,
  html_url: "https://github.com/alex/zmk-config/actions/runs/7",
};

/*
 * The real add-on, started like a chat app starts it, and the real page. Only
 * the model is missing.
 */
async function letIn(studio: Studio) {
  await studio.open("corne");
  await studio.page.locator(".ask").click();
  await studio.button("ChatGPT desktop").click();
  await studio.button("Let it in").click();
}

test("the first question works when a chat starts or restarts after Studio", async ({
  page,
  studio,
}) => {
  // Start just after a missed check. Waiting for "Connected" here would hide
  // the timeout that the first tool call can hit.
  const missed = () =>
    page.waitForEvent("requestfailed", {
      predicate: (request) =>
        request.url() === `http://127.0.0.1:${DOORS.split(",")[0]}/page`,
    });
  let next = missed();
  await letIn(studio);
  for (const stage of ["first start", "restart"]) {
    await next;
    const chat = new Chat({ ports: DOORS });
    try {
      await chat.hello();
      const { result } = await chat.use("read_keyboard");
      expect(result.content[0].text, stage).toContain("Keyboard: Corne");
      await expect(studio.panel).toContainText("Connected");
      if (stage === "first start") next = missed();
    } finally {
      await chat.close();
    }
  }
});

test("a chat app reads the keyboard, proposes, and cannot take", async ({
  page,
  studio,
}) => {
  const chat = new Chat({ ports: DOORS });
  try {
    await chat.hello({
      extensions: {
        "io.modelcontextprotocol/ui": {
          mimeTypes: ["text/html;profile=mcp-app"],
        },
      },
    });
    const nobody = await chat.use("read_keyboard");
    expect(nobody.result.content[0].text).toContain("Wafer Studio");

    await letIn(studio);
    await expect(studio.panel).toContainText("Connected", { timeout: 20_000 });

    const read = await chat.use("read_keyboard");
    expect(read.result.content[0].text).toContain('Layer 0 "Default Layer"');
    expect(read.result.structuredContent.layers[0].keys).toHaveLength(42);

    const offer = await chat.use("propose_keys", ARROWS);
    const { proposal } = offer.result.structuredContent;
    expect(proposal.state).toBe("waiting");
    await expect(page.locator(".board .key[data-changed]")).toHaveCount(4);

    // The model has the number of its own proposal, and that is not enough.
    await chat.use("decide", { proposal: proposal.id, take: true });
    await expect(studio.save).toHaveText(/^All saved/);
    await studio.decide("Take it");
    await expect(studio.save).toHaveText(/^Save 4 keys/);

    const macro = await chat.use("build_recipe", {
      kind: "macro",
      name: "My address",
      steps: [{ text: "alex@example.com" }],
    });
    expect(macro.result.content[0].text).toContain("Firmware tab");
    const code = await chat.use("read_code");
    expect(code.result.content[0].text).toContain("my_address");
  } finally {
    await chat.close();
  }
});

test.describe("the config on GitHub", () => {
  type GitHub = Awaited<ReturnType<typeof startGitHub>>;
  let github: GitHub;
  const start = async (isPrivate = false) => {
    github = await startGitHub(GITHUB_PORT, readFolder(CONFIG), { isPrivate });
  };
  test.afterEach(() => github.close());

  const messageOf = ({ world }: GitHub) =>
    world.commits.find(({ sha }: { sha: string }) => sha === world.head)
      ?.message;
  const openPage = async (studio: Studio) => {
    await studio.room("Firmware");
    await studio.panel.locator(".gh-card").first().click();
  };
  const openRepository = async (studio: Studio, link: string) => {
    await studio.panel.getByLabel("Link").fill(link);
    await studio.button("Open").click();
  };
  const signIn = async (studio: Studio, key: string) => {
    await studio.panel.getByLabel("Key", { exact: true }).fill(key);
    await studio.button("Sign in").click();
  };
  const changeKey = async (studio: Studio, position: number, to: string) => {
    await studio.room("Layers").catch(() => undefined);
    await studio.choose(position);
    await studio.tile(to).click();
    await studio.page.keyboard.press("Escape");
    await openPage(studio);
  };

  test("look first, then sign in, then one commit with one line", async ({
    studio,
  }) => {
    await start();
    await studio.open("corne");
    await openPage(studio);
    await openRepository(studio, "nonsense");
    await expect(studio.panel).toContainText("github.com/you/zmk-config");
    await openRepository(studio, "https://github.com/alex/other");
    await expect(studio.panel).toContainText("it is private, so sign in first");

    await openRepository(studio, "https://github.com/alex/zmk-config");
    const right = studio.panel.getByRole("radio", { name: KEYMAP });
    await expect(right, "it finds the one that fits").toBeChecked();
    await studio.panel
      .getByRole("radio", { name: "config/a_macropad.keymap" })
      .click();
    await expect(studio.panel).toContainText("3 keys in this file");
    await right.click();

    const link = studio.panel.getByRole("link", { name: /Make a key/ });
    await expect(link).toHaveAttribute("href", /contents=write/);
    await expect(link).toHaveAttribute("href", /target_name=alex/);
    await signIn(studio, "wrong");
    await expect(studio.panel).toContainText("does not accept");
    await signIn(studio, "reader");
    await expect(studio.panel).toContainText("may only read");
    await signIn(studio, "writer");
    await expect(studio.panel).toContainText("GitHub is up to date.");
    expect(github.world.commits, "nothing is written so far").toHaveLength(1);

    await studio.button("Back").click();
    const before = github.world.textOf(KEYMAP);
    await changeKey(studio, 13, "J");
    await expect(studio.panel.locator(".gh-files")).toContainText("+1 −1");
    await studio.panel.getByLabel("Commit message").fill("J where A was");
    await studio.button("Save to main on GitHub").click();
    await expect(studio.panel).toContainText("GitHub is up to date.");
    expect(messageOf(github)).toBe("J where A was");
    const after: string = github.world.textOf(KEYMAP);
    const lines = (text: string) => text.split("\n");
    expect(lines(after)).toHaveLength(lines(before).length);
    expect(
      lines(after).filter((line, index) => line !== lines(before)[index]),
    ).toHaveLength(1);
    expect(after).toMatch(/&kp LCTRL\s+&kp J\s+&kp S/);
  });

  for (const [conclusion, says] of [
    ["success", "Your firmware is ready"],
    ["failure", "West Build (corne)”"],
  ] as const) {
    test(`a build on GitHub ends with ${conclusion}`, async ({
      page,
      studio,
    }) => {
      test.setTimeout(90_000);
      await start();
      await studio.open("corne");
      await openPage(studio);
      await openRepository(studio, "alex/zmk-config");
      await signIn(studio, "writer");
      await expect(studio.panel).toContainText("GitHub is up to date.");
      await studio.button("Back").click();
      await changeKey(studio, 13, "J");
      await studio.button("Save to main on GitHub").click();
      await expect(studio.panel).toContainText("starts building it");
      github.world.run = { ...RUN, status: "completed", conclusion };
      // Studio asks every ten seconds.
      await expect(studio.panel).toContainText(says, { timeout: 25_000 });
      if (conclusion !== "success") return;
      await expect(
        page.getByRole("link", { name: "Download firmware" }),
      ).toHaveAttribute("href", /\/actions\/runs\/7\/artifacts\/9$/);
    });
  }

  test("nobody is overwritten", async ({ studio }) => {
    await start();
    await studio.open("corne");
    await openPage(studio);
    await openRepository(studio, "alex/zmk-config");
    await signIn(studio, "writer");
    await expect(studio.panel).toContainText("GitHub is up to date.");
    // Somebody else changes the notes in the meantime.
    const theirs = github.world
      .textOf(KEYMAP)
      .replace("do not lose them", "do not lose them, please");
    github.world.write(KEYMAP, theirs);
    await studio.button("Back").click();
    await changeKey(studio, 14, "K");
    await studio.button("Save to main on GitHub").click();
    await expect(studio.panel).toContainText("was changed on GitHub");
    expect(messageOf(github)).toBe("by hand");

    await studio.button("Read it again").click();
    await expect(studio.panel).toContainText("Which code around the keys");
    await studio.button("From GitHub").click();
    await studio.button("Save to main on GitHub").click();
    await expect(studio.panel).toContainText("GitHub is up to date.");
    const both = github.world.textOf(KEYMAP);
    expect(both).toContain("do not lose them, please");
    expect(both).toMatch(/&kp A\s+&kp K/);
  });

  test("continue with GitHub, through the add-on", async ({ page, studio }) => {
    test.setTimeout(90_000);
    await start(true);
    const addOn = new Chat(
      {
        env: { WAFER_GITHUB: `http://127.0.0.1:${GITHUB_PORT}` },
        ports: DOORS,
      },
      "--studio",
    );
    try {
      await addOn.port();
      await studio.open("corne");
      await openPage(studio);
      await openRepository(studio, "alex/zmk-config");
      await expect(studio.panel).toContainText("it is private");
      await studio.button("Continue with GitHub").click();
      await expect(studio.panel.locator(".gh-code")).toHaveText("WDJB-MJHT");
      github.world.device.answers.push({ error: "access_denied" });
      await expect(studio.panel).toContainText("Nothing was connected");

      await studio.button("Continue with GitHub").click();
      github.world.device.answers.push({
        access_token: "writer",
        expires_in: 28800,
        refresh_token: "again-1",
      });
      await expect(studio.panel).toContainText("GitHub is up to date.");
      const kept = await page.evaluate(() => ({
        always: localStorage.getItem("wafer.github"),
        now: sessionStorage.getItem("wafer.github"),
      }));
      expect(kept.always, "gone when the browser is closed").toBeNull();
      expect(kept.now).toContain("writer");
    } finally {
      // It is made to run until somebody stops it.
      addOn.child.kill();
      await addOn.exit;
    }
  });
});
