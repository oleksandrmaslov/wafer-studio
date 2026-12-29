// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * The door on this computer. The page of Studio keeps one stream open here
 * (Server-Sent Events) and posts its answers back. Only 127.0.0.1 is listened
 * to, only pages of Wafer Studio are let in, and only under the name of this
 * computer: a foreign website that lets its own name point here gets nothing.
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { MOST_BYTES } from "./core.mjs";
import { askGitHub, isQuestion } from "./github.mjs";
import { cors, isAtHome } from "./http.mjs";

/** Each chat starts its own server. The page knocks at all of these. */
export const PORTS = [47310, 47311, 47312, 47313, 47314];
const BEAT_MS = 15_000;

/** Listens on the first of the ports that is free. */
export async function openDoor({ pages, plan, version, ports = PORTS }) {
  const streams = new Map();
  const server = createServer((request, response) => {
    receive(request, response).catch(() => response.destroy());
  });

  async function receive(request, response) {
    const { origin } = request.headers;
    const path = request.url.split("?")[0];
    if (!isThisComputer(request.headers.host, server.address()?.port)) {
      return end(response, 403);
    }
    // Another server of ours says that it is there. No page can do this.
    if (path === "/neighbour" && request.method === "POST" && !origin) {
      const port = Number(await readBody(request));
      if (ports.includes(port)) pages.tell({ type: "neighbour", port });
      return end(response, 204);
    }
    if (!origin || !isAtHome(origin)) return end(response, 403);
    const headers = cors(origin);
    if (request.method === "OPTIONS") return end(response, 204, headers);
    if (path.startsWith("/chatgpt/") && plan) {
      if (request.method !== "POST") return end(response, 405, headers);
      return usePlan(path.slice(9), request, response, headers);
    }
    if (path.startsWith("/github/")) {
      if (request.method !== "POST") return end(response, 405, headers);
      return useGitHub(path.slice(8), request, response, headers);
    }
    if (path !== "/page") return end(response, 404, headers);
    if (request.method === "GET") return open(request, response, headers);
    if (request.method !== "POST") return end(response, 405, headers);

    const page = streams.get(request.headers["x-page"]);
    if (!page) return end(response, 404, headers);
    const body = await readBody(request);
    if (body === undefined) return end(response, 413, headers);
    let message;
    try {
      message = JSON.parse(body);
    } catch {
      return end(response, 400, headers);
    }
    pages.heard(page, message);
    end(response, 204, headers);
  }

  /** "Continue with ChatGPT", see plan.mjs. `x-key` is the name of a browser. */
  async function usePlan(what, request, response, headers) {
    const key = request.headers["x-key"];
    const gone = new AbortController();
    response.on("close", () => gone.abort());
    const json = { ...headers, "content-type": "application/json" };
    const sorry = ({ code = "failed", message, status = 500 }) => ({
      problem: { code, message, status },
    });
    try {
      if (what === "status" || what === "sign-out") {
        const answer = await (what === "status"
          ? plan.status(key)
          : plan.signOut(key));
        return response.writeHead(200, json).end(JSON.stringify(answer));
      }
      if (what === "sign-in") {
        // Two lines: where to send the person, and how it went.
        response.writeHead(200, {
          ...headers,
          "content-type": "application/x-ndjson",
          "cache-control": "no-store",
        });
        const line = (message) =>
          response.write(`${JSON.stringify(message)}\n`);
        try {
          line({
            done: await plan.signIn(key, {
              onAddress: (address) => line({ address }),
              signal: gone.signal,
            }),
          });
        } catch (error) {
          line(sorry(error));
        }
        return response.end();
      }
      let answer;
      if (what === "models") answer = await plan.models(key);
      else if (what === "respond") {
        const body = await readBody(request);
        if (body === undefined) return end(response, 413, headers);
        answer = await plan.respond(key, JSON.parse(body), gone.signal);
      } else return end(response, 404, headers);
      response.writeHead(answer.status, {
        ...headers,
        "content-type": answer.headers.get("content-type") ?? "text/plain",
        "cache-control": "no-store",
      });
      for await (const part of answer.body ?? []) response.write(part);
      response.end();
    } catch (error) {
      if (gone.signal.aborted) return;
      if (response.headersSent) return response.destroy();
      const { problem } = sorry(error);
      response.writeHead(problem.status, json).end(JSON.stringify({ problem }));
    }
  }

  /** "Continue with GitHub", see github.mjs. */
  async function useGitHub(what, request, response, headers) {
    if (what === "there") return end(response, 204, headers);
    if (!isQuestion(what)) return end(response, 404, headers);
    let answer;
    try {
      answer = await askGitHub(what, JSON.parse(await readBody(request)));
    } catch {
      return end(response, 502, headers);
    }
    response
      .writeHead(200, {
        ...headers,
        "content-type": "application/json",
        "cache-control": "no-store",
      })
      .end(JSON.stringify(answer));
  }

  function open(request, response, headers) {
    response.writeHead(200, {
      ...headers,
      "content-type": "text/event-stream",
      "cache-control": "no-store",
    });
    const send = (message) =>
      response.write(`data: ${JSON.stringify(message)}\n\n`);
    // Only who reads this stream knows the name, and only it may answer.
    const name = randomUUID();
    const page = pages.join(send, { end: () => response.end() });
    streams.set(name, page);
    const beat = setInterval(() => send({ type: "beat" }), BEAT_MS);
    response.on("close", () => {
      clearInterval(beat);
      streams.delete(name);
      pages.leave(page);
    });
    send({ type: "welcome", page: name, version });
  }

  for (const port of ports) {
    if (await listen(server, port)) {
      greet(port, ports);
      return {
        port,
        close() {
          server.close();
          server.closeAllConnections();
        },
      };
    }
  }
}

/** Studio does not have to knock at every door again when a chat is added. */
function greet(port, ports) {
  for (const other of ports) {
    if (other === port) continue;
    fetch(`http://127.0.0.1:${other}/neighbour`, {
      method: "POST",
      body: String(port),
      signal: AbortSignal.timeout(1000),
    }).catch(() => {});
  }
}

/** True when the port was free. */
export function listen(server, port) {
  return new Promise((resolve, reject) => {
    const failed = (error) => {
      if (error.code === "EADDRINUSE" || error.code === "EACCES")
        resolve(false);
      else reject(error);
    };
    server.once("error", failed);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", failed);
      resolve(true);
    });
  });
}

export const isThisComputer = (host, port, more = []) =>
  host === `127.0.0.1:${port}` ||
  host === `localhost:${port}` ||
  more.includes(host);

/** The body as text, or nothing when it is too large. */
export async function readBody(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size <= MOST_BYTES) parts.push(part);
  }
  return size > MOST_BYTES ? undefined : Buffer.concat(parts).toString("utf8");
}

function end(response, status, headers = {}) {
  response.writeHead(status, headers).end();
}
