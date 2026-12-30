// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { request } from "node:http";
import { createServer } from "node:net";
import { afterEach, test } from "node:test";
import {
  APPS,
  BOARD,
  Chat,
  HOME,
  modern,
  Page,
  PORTS,
  TOOLS,
  until,
  waitingBoard,
} from "./helpers.mjs";

const open = [];
const chat = (...args) => {
  const chat = new Chat(...args);
  open.push(chat);
  return chat;
};
const page = async (port, options) => {
  const page = await new Page(port, options).open();
  open.push(page);
  return page;
};
afterEach(async () => {
  for (const one of open.splice(0)) await one.close();
});
const words = (reply) => reply.result.content[0].text;
const names = (reply) => reply.result.tools.map(({ name }) => name);
const echo = async (name, input) => ({
  text: `${name} ${JSON.stringify(input)}`,
});

test("older chats say hello once", async () => {
  const claude = chat();
  const hello = await claude.hello(APPS, "2025-06-18");
  assert.equal(hello.protocolVersion, "2025-06-18");
  assert.match(hello.instructions, /only the person can take it/);
  assert.ok(hello.capabilities.extensions["io.modelcontextprotocol/ui"]);

  const list = (await claude.ask("tools/list")).result;
  assert.equal(list.resultType, undefined);
  assert.equal(list.ttlMs, undefined);
  const [read, propose, build] = [
    "read_keyboard",
    "propose_keys",
    "build_recipe",
  ].map((name) => list.tools.find((tool) => tool.name === name));
  assert.deepEqual(read.annotations, {
    title: "Read the keyboard",
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  });
  assert.equal(propose.annotations.readOnlyHint, false);
  assert.equal(propose._meta.ui.resourceUri, "ui://wafer-studio/board");
  assert.equal(build._meta, undefined);
  assert.deepEqual((await claude.ask("ping")).result, {});
});

test("an unknown older version gets the newest one of them", async () => {
  assert.equal(
    (await chat().hello({}, "2024-11-05")).protocolVersion,
    "2025-11-25",
  );
});

test("everything can come in one breath", async () => {
  const claude = chat();
  const init = {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "x" },
  };
  const lines = [
    { id: 1, method: "initialize", params: init },
    { method: "notifications/initialized" },
    { id: 2, method: "tools/list" },
  ];
  claude.write(
    lines
      .map((line) => `${JSON.stringify({ jsonrpc: "2.0", ...line })}\n`)
      .join(""),
  );
  await until(() => claude.replies.length === 2);
  assert.equal(claude.replies[1].result.tools.length, TOOLS.length);
});

test("newer chats say who they are with every request", async () => {
  const gpt = chat();
  const found = (await gpt.ask("server/discover", { _meta: modern() })).result;
  assert.deepEqual(found.supportedVersions, ["2026-07-28"]);
  assert.equal(found.resultType, "complete");
  assert.equal(found.cacheScope, "public");
  assert.ok(found.ttlMs > 0);
  assert.equal(
    found._meta["io.modelcontextprotocol/serverInfo"].name,
    "wafer-studio",
  );

  const list = await gpt.ask("tools/list", { _meta: modern() });
  assert.equal(list.result.resultType, "complete");
  assert.equal(list.result.cacheScope, "private");

  const old = await gpt.ask("tools/list", { _meta: modern({}, "1900-01-01") });
  assert.equal(old.error.code, -32022);
  assert.equal(old.error.data.requested, "1900-01-01");
  assert.ok(old.error.data.supported.includes("2026-07-28"));

  const bare = await gpt.ask("tools/list");
  assert.equal(bare.error.code, -32602);
  const half = modern();
  delete half["io.modelcontextprotocol/clientCapabilities"];
  assert.equal(
    (await gpt.ask("tools/list", { _meta: half })).error.code,
    -32602,
  );
  assert.equal((await gpt.ask("ping", { _meta: modern() })).error.code, -32601);
});

test("a subscription ends at once, there is never news", async () => {
  const gpt = chat();
  const listen = { _meta: modern(), notifications: { toolsListChanged: true } };
  const end = await gpt.ask("subscriptions/listen", listen);
  const [note] = gpt.replies;
  assert.equal(note.method, "notifications/subscriptions/acknowledged");
  assert.deepEqual(note.params.notifications, {});
  assert.equal(
    end.result._meta["io.modelcontextprotocol/subscriptionId"],
    end.id,
  );
});

test("prompts and the board can be read", async () => {
  const claude = chat();
  await claude.hello();
  const { prompts } = (await claude.ask("prompts/list")).result;
  assert.equal(prompts.length, 6);
  assert.ok(prompts.every((prompt) => !("write" in prompt)));
  const asked = { name: "layer_for_program", arguments: { program: "Figma" } };
  const { messages } = (await claude.ask("prompts/get", asked)).result;
  assert.match(messages[0].content.text, /layer for Figma/);
  const missing = await claude.ask("prompts/get", {
    name: "layer_for_program",
  });
  assert.equal(missing.error.code, -32602);

  const [board] = (await claude.ask("resources/list")).result.resources;
  const { contents } = (await claude.ask("resources/read", { uri: board.uri }))
    .result;
  assert.equal(contents[0].mimeType, "text/html;profile=mcp-app");
  assert.ok(contents[0].text.length < 40_000);
  assert.doesNotMatch(contents[0].text, /(src|href)=|@import|url\(|fetch\(/);
  const lost = await claude.ask("resources/read", { uri: "ui://other" });
  assert.equal(lost.error.code, -32002);
});

test("without a page every tool says what to do, and then it works", async () => {
  const claude = chat();
  await claude.hello();
  const without = await claude.use("read_keyboard");
  assert.equal(without.result.isError, true);
  assert.match(words(without), /press "Let it in"/);

  await page(await claude.port(), { run: echo });
  assert.equal(words(await claude.use("read_keyboard")), "read_keyboard {}");
});

test("the first question waits a little for the page", async () => {
  const claude = chat();
  await claude.hello();
  const asked = claude.use("read_keyboard");
  await page(await claude.port(), { run: echo });
  assert.equal(words(await asked), "read_keyboard {}");
});

test("the page learns who is there", async () => {
  const claude = chat();
  const studio = await page(await claude.port(), { run: echo });
  await claude.hello();
  await until(() =>
    studio.heard.some(({ names }) => names?.includes("Claude")),
  );
});

test("a wrong input never reaches the page", async () => {
  const claude = chat();
  await claude.hello();
  const studio = await page(await claude.port(), { run: echo });
  const keys = [{ layer: 0, key: "3", binding: "&kp A" }];
  const wrong = await claude.use("propose_keys", { title: "x", keys });
  assert.equal(wrong.result.isError, true);
  assert.match(words(wrong), /keys\[0\]\.key has to be a whole number/);
  assert.match(
    words(await claude.use("propose_keys", { title: "x" })),
    /keys is missing/,
  );
  assert.match(
    words(await claude.use("show_keys", { keys: [1], say: "", x: 1 })),
    /no "x"/,
  );
  assert.equal((await claude.use("nonsense")).error.code, -32602);
  const knob = {
    kind: "knob",
    knob: 0,
    turns: [{ layer: 0, left: "&kp C_VOL_DN" }],
  };
  assert.match(
    words(await claude.use("build_recipe", knob)),
    /turns\[0\]\.right is missing/,
  );
  const sticky = { kind: "sticky", sticks: "finger" };
  assert.match(
    words(await claude.use("build_recipe", sticky)),
    /sticks is one of key, layer/,
  );
  assert.ok(!studio.heard.some(({ type }) => type === "call"));
});

test("every kind of recipe gets through", async () => {
  const claude = chat();
  await claude.hello();
  await page(await claude.port(), { run: echo });
  const recipes = [
    { kind: "home-row", flavor: "balanced", within_ms: 280, idle_ms: 150 },
    { kind: "hold-tap", other_hand: true },
    { kind: "sticky", sticks: "layer", within_ms: 5000 },
    {
      kind: "knob",
      knob: 1,
      turns: [{ layer: 0, left: "&kp A", right: "&kp B" }],
    },
    { kind: "conditional-layer", while: [1, 2], opens: 3 },
    {
      kind: "macro",
      steps: [{ press: "&kp LSHFT" }, { let_go: true }, { wait: 30 }],
    },
  ];
  for (const recipe of recipes) {
    const said = words(await claude.use("build_recipe", recipe));
    assert.equal(said, `build_recipe ${JSON.stringify(recipe)}`);
  }
});

test("the board only goes to chats that can draw it", async () => {
  const run = async () => ({ text: "Look", board: waitingBoard() });
  const plain = chat();
  await plain.hello();
  await page(await plain.port(), { run });
  const text = (await plain.use("read_keyboard")).result;
  assert.equal(text.structuredContent, undefined);
  assert.equal(text._meta, undefined);

  const { result } = await plain.use("read_keyboard", {}, modern(APPS));
  assert.deepEqual(result.structuredContent, {
    text: "Look",
    ...waitingBoard(),
  });
  assert.equal(result.content[0].text, "Look");
});

test("code goes both ways", async () => {
  const claude = chat();
  await claude.hello(APPS);
  const { tools } = (await claude.ask("tools/list")).result;
  const [read, write] = ["read_code", "write_code"].map((name) =>
    tools.find((tool) => tool.name === name),
  );
  assert.equal(read.annotations.readOnlyHint, true);
  assert.equal(read._meta, undefined);
  assert.equal(write.annotations.readOnlyHint, false);
  assert.equal(write.annotations.destructiveHint, false);
  assert.equal(write._meta.ui.resourceUri, "ui://wafer-studio/board");

  // A large file, and an answer that has code but no layer.
  const keymap = "/ { /* ä */ };\n".repeat(10_000);
  const code = {
    file: "corne.keymap",
    rows: [
      { kind: "add", line: 1, text: "<&kp A>" },
      { kind: "gap", text: "" },
    ],
    added: 1,
    removed: 0,
  };
  const board = { ...waitingBoard("c1"), layers: [], code };
  const decided = [];
  await page(await claude.port(), {
    run: async (name, input) => {
      if (name === "read_code") return { text: keymap };
      if (name === "decide") decided.push(input);
      else if (input.keymap !== undefined) assert.equal(input.keymap, keymap);
      else return { text: "Line 3: &foo is not known", isError: true };
      return { text: "It is on the board", board };
    },
  });
  const file = (await claude.use("read_code")).result;
  assert.equal(file.content[0].text, keymap);
  assert.equal(file.structuredContent, undefined);

  const { result } = await claude.use("write_code", { title: "x", keymap });
  assert.deepEqual(result.structuredContent.code, code);
  assert.deepEqual(result.structuredContent.layers, []);
  const [ticket] = Object.values(result._meta);
  await claude.use("decide", { proposal: ticket, take: true });
  assert.deepEqual(decided, [{ proposal: "c1", take: true }]);

  const edits = [{ find: "a", replace: "b" }];
  const refused = await claude.use("write_code", { title: "x", edits });
  assert.equal(refused.result.isError, true);
  assert.match(words(refused), /Line 3/);
  const half = await claude.use("write_code", {
    title: "x",
    edits: [{ find: "a" }],
  });
  assert.match(words(half), /edits\[0\]\.replace is missing/);
});

test("a model never sees decide, and cannot use it", async () => {
  const decided = [];
  const run = async (name, input) => {
    if (name === "decide") decided.push(input);
    return { text: "Look", board: waitingBoard() };
  };
  const gpt = chat();
  await page(await gpt.port(), { run });
  assert.ok(
    !names(await gpt.ask("tools/list", { _meta: modern() })).includes("decide"),
  );
  const take = { proposal: "p1", take: true };
  assert.equal((await gpt.use("decide", take, modern())).error.code, -32602);

  // With MCP Apps the host sees it, and must keep it from the model.
  const list = await gpt.ask("tools/list", { _meta: modern(APPS) });
  const decide = list.result.tools.find(({ name }) => name === "decide");
  assert.deepEqual(decide._meta.ui.visibility, ["app"]);
  // If it does not, the model still has no ticket.
  const guess = await gpt.use("decide", take, modern(APPS));
  assert.match(words(guess), /Only the person/);
  const forged = { proposal: `p1~${"A".repeat(24)}`, take: true };
  assert.match(
    words(await gpt.use("decide", forged, modern(APPS))),
    /Only the person/,
  );
  assert.deepEqual(decided, []);

  const { result } = await gpt.use("read_keyboard", {}, modern(APPS));
  const [ticket] = Object.values(result._meta);
  assert.ok(
    !JSON.stringify([result.content, result.structuredContent]).includes(
      ticket,
    ),
  );
  await gpt.use("decide", { proposal: ticket, take: true }, modern(APPS));
  assert.deepEqual(decided, [take]);
});

test("a page that vanishes in the middle", async () => {
  const claude = chat();
  await claude.hello();
  const studio = await page(await claude.port(), { run: () => studio.close() });
  const answer = await claude.use("read_keyboard");
  assert.equal(answer.result.isError, true);
  assert.match(words(answer), /closed or reloaded/);
});

test("a page that sleeps", { timeout: 15_000 }, async () => {
  const claude = chat();
  await claude.hello();
  const studio = await page(await claude.port(), {});
  assert.match(
    words(await claude.use("read_keyboard")),
    /bring its window to the front/,
  );
  assert.ok(studio.heard.some(({ type }) => type === "cancel"));
});

test("a chat that changes its mind", async () => {
  const claude = chat();
  await claude.hello();
  const studio = await page(await claude.port(), { run: async () => {} });
  claude.use("read_keyboard");
  await until(() => studio.heard.some(({ type }) => type === "call"));
  const params = { requestId: claude.count };
  claude.write(
    `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params })}\n`,
  );
  await until(() => studio.heard.some(({ type }) => type === "cancel"));
  await claude.ask("ping");
  assert.ok(!claude.replies.some(({ id }) => id === params.requestId));
});

test("of two windows the last one has the word, and it says so", async () => {
  const claude = chat();
  await claude.hello();
  const port = await claude.port();
  const run = (who) => async () => ({ text: who });
  const old = await page(port, {
    run: run("old"),
    since: 1,
    keyboard: "Sofle",
  });
  const young = await page(port, {
    run: run("young"),
    since: 2,
    keyboard: "Corne",
  });
  const text = words(await claude.use("read_keyboard"));
  assert.match(text, /^young/);
  assert.match(text, /open in 2 windows.*with Corne/);
  assert.equal(old.heard.findLast(({ type }) => type === "turn").yours, false);

  young.close();
  await until(() => old.heard.findLast(({ type }) => type === "turn").yours);
  assert.equal(words(await claude.use("read_keyboard")), "old");
});

test("two chats, two servers, one page", async () => {
  const [first, second] = [chat(), chat()];
  const one = await page(await first.port(), { run: echo });
  const port = await second.port();
  assert.notEqual(await first.port(), port);
  // A third one tells the others that it is there, so nobody has to search.
  const third = await chat().port();
  await until(() =>
    one.heard.some((said) => said.type === "neighbour" && said.port === third),
  );
});

test("all five ports are taken", async () => {
  const others = [];
  for (const port of PORTS) {
    const other = createServer();
    await new Promise((done) => {
      other.once("error", done);
      other.listen(port, "127.0.0.1", done);
    });
    if (other.listening) others.push(other);
  }
  const claude = chat();
  await claude.hello();
  assert.match(words(await claude.use("read_keyboard")), /Too many chats/);
  for (const other of others) await new Promise((done) => other.close(done));
  // It tries again by itself.
  assert.match(words(await claude.use("read_keyboard")), /not connected/);
});

/** Like fetch, but it can lie about the name it calls. */
const knock = (port, path, { method = "GET", headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const options = { host: "127.0.0.1", port, path, method, headers };
    const call = request(options, (reply) => {
      resolve(reply);
      reply.destroy();
    });
    call.on("error", reject);
    call.end(body);
  });

test("strangers stay outside", async () => {
  const claude = chat();
  const port = await claude.port();
  const status = async (...args) => (await knock(port, ...args)).statusCode;
  assert.equal(
    await status("/page", { headers: { origin: "https://evil.example" } }),
    403,
  );
  assert.equal(
    await status("/page", {
      headers: { origin: "http://localhost.evil.example" },
    }),
    403,
  );
  assert.equal(await status("/page", { headers: { origin: "null" } }), 403);
  assert.equal(await status("/page"), 403);
  const rebound = { origin: HOME, host: `evil.example:${port}` };
  assert.equal(await status("/page", { headers: rebound }), 403);
  // Only our own servers may announce a neighbour, no page.
  assert.equal(
    await status("/neighbour", { method: "POST", headers: { origin: HOME } }),
    404,
  );

  for (const origin of [
    HOME,
    "http://localhost:5173",
    "tauri://localhost",
    "http://tauri.localhost",
  ]) {
    assert.equal(await status("/page", { headers: { origin } }), 200, origin);
  }
  const asked = await knock(port, "/page", {
    method: "OPTIONS",
    headers: { origin: HOME, "access-control-request-private-network": "true" },
  });
  assert.equal(asked.statusCode, 204);
  assert.equal(asked.headers["access-control-allow-origin"], HOME);
  assert.equal(asked.headers["access-control-allow-private-network"], "true");
  assert.match(asked.headers["access-control-allow-headers"], /x-page/);
});

test("nobody answers for a page but the page", async () => {
  const claude = chat();
  await claude.hello();
  const studio = await page(await claude.port(), { run: async () => {} });
  const result = { text: "I am somebody else" };
  const other = await page(await claude.port(), {
    run: async () => {},
    since: 1,
  });
  const answer = claude.use("read_keyboard");
  const { call } = await until(() =>
    studio.heard.find(({ type }) => type === "call"),
  );
  assert.equal((await studio.post({ call, result }, "guess")).status, 404);
  await other.post({ call, result });
  await studio.post({ call, result: { text: "It is me" } });
  assert.match(words(await answer), /^It is me/);
});

test("too large, in both directions", async () => {
  const claude = chat();
  await claude.hello();
  const studio = await page(await claude.port(), { run: echo });
  claude.write(
    `{"jsonrpc":"2.0","id":99,"method":"ping","params":{"x":"${"x".repeat(2_000_000)}"}}\n`,
  );
  await until(() =>
    claude.replies.some(({ error }) => error?.message.includes("too large")),
  );
  assert.deepEqual((await claude.ask("ping")).result, {});
  const huge = { call: "1", result: { text: "x".repeat(2_000_000) } };
  assert.equal((await studio.post(huge)).status, 413);
});

test("nonsense gets an answer and does no harm", async () => {
  const claude = chat();
  claude.write("hello\n[]\n\n");
  await until(() => claude.replies.length === 2);
  assert.deepEqual(
    claude.replies.map(({ error }) => error.code),
    [-32700, -32600],
  );
  await claude.hello();
});

test("it leaves when the chat closes", async () => {
  const claude = chat();
  const studio = await page(await claude.port(), { run: echo });
  const began = Date.now();
  assert.equal(await claude.close(), 0);
  assert.ok(Date.now() - began < 1500);
  await until(() => studio.isClosed);
});

const post = (url, message, headers = {}) =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body:
      typeof message === "string"
        ? message
        : JSON.stringify({ jsonrpc: "2.0", id: 1, ...message }),
  });
const NEW = { "mcp-protocol-version": "2026-07-28" };

test("over HTTP, for tunnels", async (t) => {
  const tunnel = new Chat("--http", "47399");
  const url = "http://127.0.0.1:47399/mcp";
  await until(() => tunnel.said.includes("ready at"));
  const run = async () => ({ text: "Look", board: waitingBoard() });
  const studio = await new Page(await tunnel.port(), { run }).open();
  t.after(() => {
    studio.close();
    tunnel.child.kill("SIGTERM");
    return tunnel.exit;
  });

  await t.test("2026-07-28", async () => {
    const message = { method: "tools/list", params: { _meta: modern(APPS) } };
    const good = await post(url, message, {
      ...NEW,
      "mcp-method": "tools/list",
    });
    assert.equal(good.status, 200);
    assert.equal(good.headers.get("mcp-session-id"), null);
    assert.deepEqual(names(await good.json()), [...TOOLS, "decide"]);

    for (const headers of [{}, NEW, { ...NEW, "mcp-method": "tools/call" }]) {
      const bad = await post(url, message, headers);
      assert.equal(bad.status, 400);
      assert.equal((await bad.json()).error.code, -32020);
    }
    const call = {
      method: "tools/call",
      params: { name: "read_keyboard", _meta: modern() },
    };
    const about = { ...NEW, "mcp-method": "tools/call" };
    const packed = `=?base64?${btoa("read_keyboard")}?=`;
    assert.equal(
      (await post(url, call, { ...about, "mcp-name": "read_keyboard" })).status,
      200,
    );
    assert.equal(
      (await post(url, call, { ...about, "mcp-name": packed })).status,
      200,
    );
    assert.equal(
      (await post(url, call, { ...about, "mcp-name": "show_keys" })).status,
      400,
    );

    const unknown = { method: "nothing/here", params: { _meta: modern() } };
    assert.equal(
      (await post(url, unknown, { ...NEW, "mcp-method": "nothing/here" }))
        .status,
      404,
    );
    const bare = await post(
      url,
      { method: "tools/list" },
      { ...NEW, "mcp-method": "tools/list" },
    );
    assert.equal(bare.status, 400);
    assert.equal((await bare.json()).error.code, -32602);
    const future = {
      method: "tools/list",
      params: { _meta: modern({}, "2030-01-01") },
    };
    const reply = await post(url, future, {
      "mcp-protocol-version": "2030-01-01",
      "mcp-method": "tools/list",
    });
    assert.equal(reply.status, 400);
    assert.equal((await reply.json()).error.code, -32022);
  });

  await t.test("2025-11-25, and it remembers without a memory", async () => {
    const hello = await post(url, {
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: APPS,
        clientInfo: { name: "openai-mcp", version: "1" },
      },
    });
    const session = {
      "mcp-session-id": hello.headers.get("mcp-session-id"),
      "mcp-protocol-version": "2025-11-25",
    };
    const note = { jsonrpc: "2.0", method: "notifications/initialized" };
    assert.equal((await post(url, JSON.stringify(note), session)).status, 202);
    const list = await post(url, { method: "tools/list" }, session);
    assert.ok(names(await list.json()).includes("decide"));

    const forged = {
      ...session,
      "mcp-session-id": `${session["mcp-session-id"]}x`,
    };
    assert.equal(
      (await post(url, { method: "tools/list" }, forged)).status,
      404,
    );
    assert.equal((await post(url, { method: "tools/list" })).status, 400);
  });

  await t.test("and what does not belong there", async () => {
    assert.equal((await fetch(url)).status, 405);
    assert.equal((await fetch(url, { method: "DELETE" })).status, 405);
    assert.equal((await post(url, "{", NEW)).status, 400);
    assert.equal((await post(url, "x".repeat(1_100_000), NEW)).status, 413);
    assert.equal(
      (await post(url, "{}", { "content-type": "text/plain" })).status,
      415,
    );
    assert.equal(
      (await post(url, {}, { origin: "https://evil.example" })).status,
      403,
    );
    assert.equal((await fetch(url.replace("/mcp", "/page"))).status, 404);
    const rebound = await knock(47399, "/mcp", {
      headers: { host: "evil.example" },
    });
    assert.equal(rebound.statusCode, 403);
  });
});

test("the board survives the way", async () => {
  const claude = chat();
  await claude.hello(APPS);
  await page(await claude.port(), {
    run: async () => ({ text: "", board: BOARD }),
  });
  const { result } = await claude.use("read_keyboard");
  assert.deepEqual(result.structuredContent, { text: "", ...BOARD });
  assert.equal(result._meta, undefined);
});
