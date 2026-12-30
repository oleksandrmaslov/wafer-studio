// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * The page's side (link.ts, webmcp.ts) against the real server, without a
 * browser: Node takes the types away, and what a window has is made up here.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { afterEach, test } from "node:test";
import { APPS, Chat, HOME, PORTS, TOOLS, until } from "./helpers.mjs";

registerHooks({
  load(url, context, next) {
    if (url.endsWith("/assistant/link.ts")) {
      const loaded = next(url, context);
      return {
        ...loaded,
        source: String(loaded.source).replaceAll("4731", "4831"),
      };
    }
    if (!url.endsWith("/assistant/tools.json")) return next(url, context);
    const parts = Object.entries(
      JSON.parse(readFileSync(new URL(url), "utf8")),
    );
    const source = parts.map(
      ([name, part]) => `export const ${name} = ${JSON.stringify(part)};`,
    );
    return { format: "module", source: source.join("\n"), shortCircuit: true };
  },
});

/** As in a browser, and it writes down where somebody knocked. */
const knocks = [];
globalThis.EventSource = class {
  constructor(url) {
    knocks.push(Number(new URL(url).port));
    this.stop = new AbortController();
    this.listen(url).catch(() => {});
  }
  async listen(url) {
    try {
      const { signal } = this.stop;
      const reply = await plainFetch(url, {
        headers: { origin: HOME },
        signal,
      });
      let rest = "";
      for await (const text of reply.body.pipeThrough(
        new TextDecoderStream(),
      )) {
        const events = (rest + text).split("\n\n");
        rest = events.pop();
        for (const event of events) this.onmessage?.({ data: event.slice(6) });
      }
    } catch {
      // The browser says the same for all of it.
    }
    if (!this.stop.signal.aborted) this.onerror?.();
  }
  close() {
    this.stop.abort();
  }
};
const plainFetch = fetch;
globalThis.fetch = (url, init = {}) =>
  plainFetch(url, { ...init, headers: { ...init.headers, origin: HOME } });
globalThis.window = globalThis;
globalThis.document = Object.assign(new EventTarget(), { hidden: false });
globalThis.location = new URL("http://localhost:5173/");
for (const name of ["addEventListener", "removeEventListener"]) {
  globalThis[name] = document[name].bind(document);
}

const { connectLocal, connectRelay, makeSecret, relayAddress } = await import(
  "../../src/studio/assistant/link.ts"
);
const { offerTools } = await import("../../src/studio/assistant/webmcp.ts");

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});
const chat = async () => {
  const chat = new Chat();
  open.push(() => chat.close());
  await chat.port();
  return chat;
};
const connect = (run, hello = () => ({ keyboard: "Corne" })) => {
  const states = [];
  const stop = connectLocal({
    run,
    hello,
    onState: (state) => states.push(state),
  });
  open.push(stop);
  return { stop, states, now: () => states.at(-1) };
};

test("finds a chat, answers it, and notices when it leaves", async () => {
  const claude = await chat();
  await claude.hello(APPS);
  const seen = [];
  const { states, now } = connect(async (name, input) => {
    seen.push([name, input]);
    return { text: "Here" };
  });
  assert.deepEqual(states[0], { state: "searching", clients: [] });
  await until(() => now().clients.includes("Claude"));
  assert.equal(now().state, "connected");

  const input = { keys: [3], say: "There" };
  const reply = await claude.use("show_keys", input);
  assert.equal(reply.result.content[0].text, "Here");
  assert.deepEqual(seen, [["show_keys", input]]);

  await claude.close();
  await until(() => now().state === "lost");
  assert.deepEqual(now().clients, []);
});

test("a second chat is found without searching", async () => {
  await (await chat()).hello();
  const { now } = connect(async () => ({ text: "" }));
  await until(() => now().state === "connected");
  knocks.length = 0;
  const second = await chat();
  await second.ask("server/discover", {
    _meta: {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {},
      "io.modelcontextprotocol/clientInfo": {
        name: "openai-mcp",
        version: "1",
      },
    },
  });
  await until(() => now().clients.length === 2);
  assert.deepEqual(now().clients, ["Claude", "ChatGPT"]);
  assert.deepEqual(knocks, [await second.port()]);
});

test("an error in Studio is an answer too, and a question can be taken back", async () => {
  const claude = await chat();
  await claude.hello();
  let signal;
  const { now } = connect((name, _, stop) => {
    if (name === "read_keyboard") throw new Error("No keyboard.");
    signal = stop;
    return new Promise(() => {});
  });
  await until(() => now().state === "connected");
  const { result } = await claude.use("read_keyboard");
  assert.equal(result.isError, true);
  assert.equal(result.content[0].text, "That did not work. No keyboard.");

  claude.use("show_keys", { keys: [1], say: "x" });
  await until(() => signal);
  const params = { requestId: claude.count };
  claude.write(
    `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params })}\n`,
  );
  await until(() => signal.aborted);
});

test("the first question reaches a page that was already looking", async () => {
  knocks.length = 0;
  connect(async () => ({ text: "Here" }));
  await until(() => knocks.includes(PORTS[0]));
  const claude = await chat();
  await claude.hello();
  const { result } = await claude.use("read_keyboard");
  assert.equal(result.content[0].text, "Here");
});

test("keeps looking for the first chat, and stops when switched off", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  // Refuse each connection on the same clock as the retry timer.
  t.mock.method(EventSource.prototype, "listen", async function () {
    await Promise.resolve();
    this.onerror();
  });
  knocks.length = 0;
  const { stop } = connect(async () => ({ text: "" }));
  await Promise.resolve();
  assert.deepEqual(knocks, PORTS);
  for (let i = 0; i < 150; i++) {
    knocks.length = 0;
    t.mock.timers.tick(2_000);
    await Promise.resolve();
    assert.deepEqual(knocks, (i + 1) % 30 === 0 ? PORTS : [PORTS[0]]);
  }
  stop();
  knocks.length = 0;
  t.mock.timers.tick(120_000);
  assert.deepEqual(knocks, []);
});

test("more windows than there is room for take turns, and not all the time", async () => {
  await chat();
  // The server keeps eight and lets the oldest go when one more comes.
  for (let count = 0; count < 9; count++) {
    const { now } = connect(async () => ({ text: "" }));
    await until(() => now().state !== "searching");
  }
  knocks.length = 0;
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  assert.ok(knocks.length < 30, `${knocks.length} in a second and a half`);
});

test("the address of the relay", () => {
  const secret = makeSecret();
  assert.match(secret, /^[\w-]{32}$/);
  assert.notEqual(secret, makeSecret());
  const address = relayAddress(" https://relay.example.dev/ ", secret);
  assert.equal(address, `https://relay.example.dev/s/${secret}/mcp`);
  const states = [];
  connectRelay({
    url: "not an address",
    secret,
    run: async () => ({ text: "" }),
    hello: () => ({ keyboard: "" }),
    onState: (state) => states.push(state),
  })();
  assert.deepEqual(states, [{ state: "searching", clients: [] }]);
});

test("WebMCP, in both shapes, without decide", async () => {
  const run = async (name) => ({ text: `did ${name}` });
  // Nothing there: nothing happens.
  offerTools(run)();

  const registry = () => {
    const tools = new Map();
    return {
      tools,
      // Rejects when it is taken back, as the real one does.
      registerTool: (tool, { signal }) =>
        new Promise((_, reject) => {
          tools.set(tool.name, tool);
          signal.addEventListener("abort", () => {
            tools.delete(tool.name);
            reject(signal.reason);
          });
        }),
    };
  };
  document.modelContext = registry();
  let stop = offerTools(run);
  const { tools } = document.modelContext;
  assert.deepEqual([...tools.keys()], TOOLS);
  assert.equal(tools.get("show_keys").annotations.readOnlyHint, true);
  assert.equal(tools.get("show_keys").inputSchema.type, "object");
  assert.equal(await tools.get("show_keys").execute({}, {}), "did show_keys");
  assert.match(
    await tools.get("read_keyboard").execute({}),
    /only the person can take it.*\n\ndid read_keyboard$/s,
  );
  stop();
  assert.equal(tools.size, 0);

  window.toolManager = registry();
  stop = offerTools(run);
  assert.equal(document.modelContext.tools.size, 0);
  const { name, execute, naturalLanguageProperties, ...rest } =
    window.toolManager.tools.get("propose_keys");
  assert.deepEqual(rest, {});
  assert.equal(naturalLanguageProperties.annotations.effectHint, "modifies");
  assert.ok(naturalLanguageProperties.outputSchema);
  assert.equal(await execute({}), `did ${name}`);
  stop();

  window.toolManager = {
    registerTool: () => assert.fail("a shape we do not know"),
  };
  offerTools(run)();
});
