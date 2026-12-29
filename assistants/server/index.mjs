#!/usr/bin/env node
// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * Lets a chatbot work with the keyboard that is open in Wafer Studio.
 * The chat starts this and talks to it over stdin and stdout. Nothing leaves
 * this computer, nothing is stored, and a proposal only shows on the board:
 * the person takes it, and the person saves it.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createCore, MOST_BYTES, refusal } from "./core.mjs";
import { createEndpoint } from "./http.mjs";
import { isThisComputer, listen, openDoor, PORTS, readBody } from "./local.mjs";
import { createPages } from "./pages.mjs";
import { createPlan } from "./plan.mjs";

const HELP = `wafer-studio-mcp: your chatbot for the keyboard in Wafer Studio

  wafer-studio-mcp                     for a chat that starts it (stdio)
  wafer-studio-mcp --http [port]       for a tunnel: http://127.0.0.1:47320/mcp
  wafer-studio-mcp --allow-host name   with --http: a tunnel that sends its own name
  wafer-studio-mcp --studio            without a chat: Studio can sign in with
                                       ChatGPT through it, as long as it runs
  wafer-studio-mcp --version

Then open Wafer Studio, connect the keyboard, open Ask, pick your app under
"The app you chat in", and press "Let it in".`;

const file = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const { version } = JSON.parse(file("package.json"));
// stdout belongs to the protocol. What people should read goes here.
const say = (line) => process.stderr.write(`wafer-studio: ${line}\n`);

const options = read(process.argv.slice(2));
if (options.print) {
  console.log(options.print);
} else {
  await start(options);
}

function read(args) {
  const options = { hosts: [] };
  for (let i = 0; i < args.length; i++) {
    const next = args[i + 1];
    if (args[i] === "--version") return { print: version };
    if (args[i] === "--http") {
      options.port = /^\d+$/.test(next) ? Number(args[++i]) : 47320;
    } else if (args[i] === "--studio") {
      options.isAlone = true;
    } else if (args[i] === "--allow-host" && next) {
      options.hosts.push(args[++i]);
    } else {
      return { print: HELP };
    }
  }
  return options;
}

async function start({ port, hosts, isAlone }) {
  const pages = createPages({ grace: 4000 });
  // Only for the tests, so that they do not meet a Studio that is open.
  const ports = process.env.WAFER_STUDIO_PORTS?.split(",").map(Number);
  let door;
  let opening;
  /** All ports can be taken by other chats, so try again with each question. */
  const open = () =>
    (opening ??= openDoor({ pages, plan: createPlan(), version, ports })
      .then((opened) => {
        door = opened;
        if (door) say(`waiting for Wafer Studio on port ${door.port}`);
        else opening = undefined;
      })
      .catch((error) => {
        opening = undefined;
        say(error.message);
      }));

  const core = createCore({
    spec: JSON.parse(file("tools.json")),
    board: file("board.html"),
    version,
    key: randomBytes(32).toString("hex"),
    async call(name, input, how) {
      await open();
      if (door) return pages.call(name, input, how);
      const text = `Too many chats are connected to Wafer Studio already, ${PORTS.length} at once work. Ask the person to close one, then try again.`;
      return { text, isError: true };
    },
  });
  await open();

  if (isAlone) {
    if (door) say("Go to Wafer Studio and press Continue with ChatGPT.");
    else say("All ports are taken. Close a chat that uses the keyboard.");
    // Until somebody stops it.
    if (door) await new Promise(() => {});
  } else if (port === undefined) {
    await serveStdio(core, pages);
  } else {
    await serveHttp(core, pages, port, hosts);
  }
  door?.close();
  // Nothing should hold it now. If something does, the chat need not wait.
  setTimeout(() => process.exit(), 300).unref();
}

/** One message per line. Ends when the chat closes it. */
function serveStdio(core, pages) {
  return new Promise((finish) => {
    const running = new Map();
    let session;
    let greeting;
    let rest = "";
    let isTooLong = false;
    const write = (message) =>
      process.stdout.write(`${JSON.stringify(message)}\n`);

    async function take(line) {
      if (!line.trim()) return;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return write(refusal(-32700, "This is not JSON").reply);
      }
      const { id, method, params } = message ?? {};
      if (method === "notifications/cancelled") {
        return running.get(params?.requestId)?.abort();
      }
      const stop = new AbortController();
      if (id !== undefined) running.set(id, stop);
      // Whatever comes in the same breath as the greeting waits for it.
      const isGreeting = method === "initialize";
      if (!isGreeting) await greeting;
      const doing = core.handle(message, { session, signal: stop.signal });
      if (isGreeting) greeting = doing.then((done) => (session = done.session));
      const done = await doing;
      if (running.get(id) === stop) running.delete(id);
      if (done.client) pages.meet(done.client.name);
      for (const note of done.notes ?? []) write(note);
      if (done.reply) write(done.reply);
    }

    function stop() {
      for (const call of running.values()) call.abort();
      finish();
    }

    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (text) => {
      const lines = (rest + text).split("\n");
      rest = lines.pop();
      for (const line of lines) {
        // The end of a line that was refused already.
        if (isTooLong) isTooLong = false;
        else if (line.length > MOST_BYTES) tooLong();
        else take(line);
      }
      if (rest.length > MOST_BYTES) {
        if (!isTooLong) tooLong();
        isTooLong = true;
        rest = "";
      }
    });
    const tooLong = () =>
      write(refusal(-32600, "The message is too large").reply);
    process.stdin.on("end", stop);
    process.stdin.on("error", stop);
    process.stdout.on("error", stop);
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
  });
}

/** For tunnels. A door of its own, so that a tunnel never reaches the page's. */
async function serveHttp(core, pages, port, hosts) {
  const answer = createEndpoint(core);
  const server = createServer(async (request, response) => {
    const { host } = request.headers;
    const isHere = isThisComputer(host, port, hosts);
    if (!isHere || request.url.split("?")[0] !== "/mcp") {
      if (!isHere)
        say(
          `refused the name ${host}. If it is your tunnel: --allow-host ${host}`,
        );
      return response.writeHead(isHere ? 404 : 403).end();
    }
    const stop = new AbortController();
    // Who hangs up does not want the answer any more.
    response.on("close", () => response.writableEnded || stop.abort());
    try {
      const body = await readBody(request);
      const { method, headers } = request;
      const reply = await answer(
        new Request(`http://${host}/mcp`, {
          method,
          headers: plainHeaders(headers),
          // One byte too many is enough for the endpoint to refuse it.
          ...(method === "POST" && {
            body: body ?? " ".repeat(MOST_BYTES + 1),
          }),
        }),
        { signal: stop.signal, onClient: pages.meet },
      );
      response.writeHead(reply.status, Object.fromEntries(reply.headers));
      response.end(await reply.text());
    } catch {
      response.destroy();
    }
  });
  if (!(await listen(server, port))) {
    say(`port ${port} is taken. Choose another one: --http 47321`);
    process.exitCode = 1;
    return;
  }
  say(`ready at http://127.0.0.1:${port}/mcp`);
  await new Promise((stop) => {
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
  });
  server.close();
  server.closeAllConnections();
}

/** Without what belongs to the connection and not to the message. */
function plainHeaders(headers) {
  const {
    host: _,
    connection: __,
    "content-length": ___,
    "transfer-encoding": ____,
    ...rest
  } = headers;
  return Object.entries(rest).map(([name, value]) => [name, String(value)]);
}
