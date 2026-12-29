// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * The relay, with the real page side (link.ts) at one end. It needs a relay that
 * runs, see relay/README.md:
 *
 *   WAFER_RELAY=http://127.0.0.1:8787 node --test assistants/test/relay.test.mjs
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { APPS, HOME, modern, TOOLS, until, waitingBoard } from "./helpers.mjs";

const url = process.env.WAFER_RELAY;
const options = { skip: !url && "WAFER_RELAY is not set" };
const Plain = globalThis.WebSocket;
let origin = HOME;
// A browser says by itself where a page comes from.
globalThis.WebSocket = class extends Plain {
  constructor(address) {
    super(address, { headers: { origin } });
  }
};
globalThis.window = globalThis;
globalThis.document = Object.assign(new EventTarget(), { hidden: false });
for (const name of ["addEventListener", "removeEventListener"]) {
  globalThis[name] = document[name].bind(document);
}
const { connectRelay, makeSecret, relayAddress } = await import(
  "../../src/studio/assistant/link.ts"
);

const ask = async (secret, name, args = {}, capabilities = APPS) => {
  const params = { name, arguments: args, _meta: modern(capabilities) };
  const headers = {
    "content-type": "application/json",
    "mcp-protocol-version": "2026-07-28",
    "mcp-method": "tools/call",
    "mcp-name": name,
  };
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params,
  });
  const reply = await fetch(relayAddress(url, secret), {
    method: "POST",
    headers,
    body,
  });
  return { status: reply.status, ...(await reply.json()) };
};
const words = (reply) => reply.result.content[0].text;
const connect = (t, secret, run) => {
  const states = [];
  const stop = connectRelay({
    url,
    secret,
    run,
    hello: () => ({ keyboard: "Corne" }),
    onState: (state) => states.push(state),
  });
  t.after(stop);
  return { stop, now: () => states.at(-1) };
};

test("a chat on the web and a page meet", options, async (t) => {
  const secret = makeSecret();
  assert.match(words(await ask(secret, "read_keyboard")), /not connected/);

  const decided = [];
  const { stop, now } = connect(t, secret, async (name, input) => {
    if (name === "decide") decided.push(input);
    return { text: `did ${name}`, board: waitingBoard() };
  });
  await until(() => now().state === "connected");
  const { result } = await ask(secret, "read_keyboard");
  assert.equal(result.content[0].text, "did read_keyboard");
  assert.equal(result.structuredContent.keyboard, "Corne");
  await until(() => now().clients.includes("ChatGPT"));

  const take = { proposal: "p1", take: true };
  assert.match(words(await ask(secret, "decide", take)), /Only the person/);
  assert.equal((await ask(secret, "decide", take, {})).error.code, -32602);
  const [ticket] = Object.values(result._meta).filter(
    (value) => typeof value === "string",
  );
  await ask(secret, "decide", { proposal: ticket, take: true });
  assert.deepEqual(decided, [take]);

  // Another address is another room.
  assert.match(
    words(await ask(makeSecret(), "read_keyboard")),
    /not connected/,
  );
  stop();
  await until(async () =>
    /not connected/.test(words(await ask(secret, "read_keyboard"))),
  );
});

test(
  "it still works after a sleep",
  { ...options, timeout: 40_000 },
  async (t) => {
    const secret = makeSecret();
    const { now } = connect(t, secret, async () => ({ text: "Awake" }));
    await until(() => now().state === "connected");
    await ask(secret, "read_keyboard");
    // A room falls asleep after ten seconds without a message.
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    assert.equal(words(await ask(secret, "read_keyboard")), "Awake");
    assert.equal(now().state, "connected");
  },
);

test("a page that leaves in the middle", options, async (t) => {
  const secret = makeSecret();
  const { stop, now } = connect(
    t,
    secret,
    () => (stop(), new Promise(() => {})),
  );
  await until(() => now().state === "connected");
  assert.match(words(await ask(secret, "read_keyboard")), /closed or reloaded/);
});

test("the older revision remembers without a memory", options, async () => {
  const address = relayAddress(url, makeSecret());
  const post = (message, headers = {}) =>
    fetch(address, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...message }),
    });
  const params = {
    protocolVersion: "2025-11-25",
    capabilities: APPS,
    clientInfo: { name: "claude-ai", version: "1" },
  };
  const hello = await post({ method: "initialize", params });
  const session = { "mcp-session-id": hello.headers.get("mcp-session-id") };
  const list = await (await post({ method: "tools/list" }, session)).json();
  assert.equal(list.result.tools.length, TOOLS.length + 1);
  // The session of one room is worth nothing in another.
  const other = await fetch(relayAddress(url, makeSecret()), {
    method: "POST",
    headers: { "content-type": "application/json", ...session },
    body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
  });
  assert.equal(other.status, 404);
});

test("strangers, short secrets, too much and too large", options, async (t) => {
  const refused = (address) =>
    new Promise((resolve) => {
      const socket = new WebSocket(address);
      socket.onopen = () => (socket.close(), resolve(false));
      socket.onerror = () => resolve(true);
    });
  const page = relayAddress(url, makeSecret())
    .replace(/^http/, "ws")
    .replace(/mcp$/, "page");
  t.after(() => (origin = HOME));
  origin = "https://evil.example";
  assert.equal(await refused(page), true);
  origin = HOME;
  assert.equal(await refused(page), false);

  const status = async (path, init) =>
    (await fetch(`${url}${path}`, init)).status;
  assert.equal(await status("/"), 404);
  assert.equal(
    await status(`/s/${"a".repeat(26)}/mcp`, { method: "POST" }),
    404,
  );
  const post = {
    method: "POST",
    headers: { "content-type": "application/json" },
  };
  const room = `/s/${makeSecret()}/mcp`;
  assert.equal(
    await status(room, { ...post, body: "x".repeat(1_100_000) }),
    413,
  );
  assert.equal(
    await status(room, {
      ...post,
      headers: { ...post.headers, origin: "https://evil.example" },
      body: "{}",
    }),
    403,
  );
  assert.equal(await status(room), 405);

  const secret = makeSecret();
  const many = await Promise.all(
    Array.from({ length: 260 }, () => ask(secret, "nothing")),
  );
  assert.ok(many.some(({ status }) => status === 429));
});
