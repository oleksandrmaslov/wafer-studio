// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* A chat that starts the server, and a page of Studio, both without a browser. */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { copyTools } from "../build.mjs";

copyTools();

export const SERVER = fileURLToPath(
  new URL("../server/index.mjs", import.meta.url),
);
/** Not the real ones: a Studio that is open here would answer as well. */
export const PORTS = [48310, 48311, 48312, 48313, 48314];
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
/** The tools a model sees, by name. */
export const TOOLS = JSON.parse(read("../server/tools.json")).tools.map(
  ({ name }) => name,
);
export const HOME = "https://oleksandrmaslov.github.io";
export const APPS = {
  extensions: {
    "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] },
  },
};
export const BOARD = {
  keyboard: "Corne",
  width: 2,
  height: 1,
  layers: [
    {
      name: "Base",
      number: 0,
      keys: [
        { x: 0, y: 0, w: 1, h: 1, main: "A" },
        { x: 1, y: 0, w: 1, h: 1, main: "B", changed: true },
      ],
    },
  ],
};
export const waitingBoard = (id = "p1") => ({
  ...BOARD,
  proposal: { id, title: "One key", count: 1, state: "waiting" },
});

/** `_meta` of a request of 2026-07-28. */
export const modern = (capabilities = {}, version = "2026-07-28") => ({
  "io.modelcontextprotocol/protocolVersion": version,
  "io.modelcontextprotocol/clientCapabilities": capabilities,
  "io.modelcontextprotocol/clientInfo": {
    name: "openai-mcp",
    version: "1.0.0",
  },
});

export const until = async (test, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    const value = await test();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Nothing happened: ${test}`);
};

export class Chat {
  /** Arguments for the server, or `{ ports, env }` and then the arguments. */
  constructor(...args) {
    const { ports = PORTS.join(), env = {} } =
      typeof args[0] === "object" ? args.shift() : {};
    this.child = spawn(process.execPath, [SERVER, ...args], {
      env: { ...process.env, WAFER_STUDIO_PORTS: ports, ...env },
    });
    this.replies = [];
    this.waiting = new Map();
    this.said = "";
    this.count = 0;
    this.child.stderr.on("data", (text) => (this.said += text));
    this.exit = new Promise((resolve) => this.child.on("exit", resolve));
    createInterface({ input: this.child.stdout }).on("line", (line) => {
      const message = JSON.parse(line);
      this.replies.push(message);
      this.waiting.get(message.id)?.(message);
    });
  }
  /** The port where this one waits for Studio. */
  async port() {
    return Number(await until(() => this.said.match(/on port (\d+)/)?.[1]));
  }
  write(text) {
    this.child.stdin.write(text);
  }
  ask(method, params) {
    const id = ++this.count;
    this.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    return new Promise((resolve) => this.waiting.set(id, resolve));
  }
  async hello(capabilities = {}, protocolVersion = "2025-11-25") {
    const clientInfo = { name: "claude-ai", version: "1.0.0" };
    const reply = await this.ask("initialize", {
      protocolVersion,
      capabilities,
      clientInfo,
    });
    this.write(`{"jsonrpc":"2.0","method":"notifications/initialized"}\n`);
    return reply.result;
  }
  async use(name, input = {}, _meta) {
    return this.ask("tools/call", {
      name,
      arguments: input,
      ...(_meta && { _meta }),
    });
  }
  async close() {
    this.child.stdin.end();
    return this.exit;
  }
}

/** Studio, as far as the server can tell. */
export class Page {
  constructor(
    port,
    { run, keyboard = "Corne", since = Date.now(), origin = HOME },
  ) {
    Object.assign(this, { port, run, keyboard, since, origin });
    this.heard = [];
    this.stop = new AbortController();
  }
  async open() {
    const reply = await fetch(`http://127.0.0.1:${this.port}/page`, {
      headers: { origin: this.origin, accept: "text/event-stream" },
      signal: this.stop.signal,
    });
    this.status = reply.status;
    if (!reply.ok) return this;
    this.listen(reply.body).catch(() => (this.isClosed = true));
    await until(() => this.heard.some(({ type }) => type === "turn"));
    return this;
  }
  async listen(body) {
    let rest = "";
    for await (const text of body.pipeThrough(new TextDecoderStream())) {
      const events = (rest + text).split("\n\n");
      rest = events.pop();
      for (const event of events) this.take(JSON.parse(event.slice(6)));
    }
    this.isClosed = true;
  }
  async take(message) {
    this.heard.push(message);
    if (message.type === "welcome") {
      this.name = message.page;
      this.post({ keyboard: this.keyboard, since: this.since });
    }
    if (message.type !== "call" || !this.run) return;
    this.post({ got: message.call });
    const result = await this.run(message.name, message.input);
    if (result) this.post({ call: message.call, result });
  }
  post(message, page = this.name) {
    return fetch(`http://127.0.0.1:${this.port}/page`, {
      method: "POST",
      headers: {
        origin: this.origin,
        "content-type": "application/json",
        "x-page": page,
      },
      body: JSON.stringify(message),
    });
  }
  close() {
    this.stop.abort();
  }
}
