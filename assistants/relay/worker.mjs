// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * Where a chat on the web and a page of Wafer Studio meet. Neither can reach the
 * other, but both can reach this. The page opens a WebSocket and stays, the chat
 * asks over HTTP, and both know the same secret address:
 *
 *   wss://…/s/<secret>/page    Studio
 *   https://…/s/<secret>/mcp   the chat
 *
 * Each secret is a room of its own (a Durable Object). It passes messages on and
 * forgets them: nothing is stored and nothing is logged. While nobody asks, the
 * room sleeps and the page stays connected (WebSocket hibernation).
 */
import { DurableObject } from "cloudflare:workers";
import board from "../server/board.html";
import { createCore, MOST_BYTES, refusal } from "../server/core.mjs";
import { createEndpoint, isAtHome } from "../server/http.mjs";
import { version } from "../server/package.json";
import { createPages } from "../server/pages.mjs";
import spec from "../server/tools.json";

/** 27 letters of base64 are 160 bits. Studio makes 32. */
const ADDRESS = /^\/s\/([\w-]{27,128})\/(page|mcp)$/;
/** In a minute, for one room. */
const MOST = { mcp: 240, page: 30, message: 600 };

export default {
  async fetch(request, env) {
    const [, secret] = new URL(request.url).pathname.match(ADDRESS) ?? [];
    if (!secret) return new Response("Not here.\n", { status: 404 });
    // The room goes by a fingerprint, so the secret is not even a name.
    const bytes = new TextEncoder().encode(secret);
    const print = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const name = [...print].map((byte) => byte.toString(16)).join("-");
    return env.ROOM.get(env.ROOM.idFromName(name)).fetch(request);
  },
};

export class Room extends DurableObject {
  pages = createPages();
  sockets = new Map();
  counts = { minute: 0 };

  constructor(ctx, env) {
    super(ctx, env);
    this.origins = (env.ORIGINS ?? "").split(/[\s,]+/).filter(Boolean);
    // Answered without waking up.
    const pair = new WebSocketRequestResponsePair("ping", "pong");
    ctx.setWebSocketAutoResponse(pair);
    // Awake again. Who is connected is written on the connections themselves.
    for (const socket of ctx.getWebSockets()) {
      this.seat(socket, socket.deserializeAttachment() ?? undefined);
    }
  }

  async fetch(request) {
    const [, secret, side] = new URL(request.url).pathname.match(ADDRESS);
    if (this.isTooMuch(side)) {
      return side === "mcp"
        ? reply(refusal(-32600, "Too many requests. Wait a minute.", 429))
        : new Response(null, { status: 429 });
    }
    if (side === "page") return this.open(request);

    const { origins, pages } = this;
    this.answer ??= createEndpoint(
      createCore({ spec, board, version, key: secret, call: pages.call }),
      { origins },
    );
    return this.answer(request, {
      signal: request.signal,
      onClient: (name) => pages.meet(name) && this.remember(),
    });
  }

  open(request) {
    if (request.headers.get("upgrade") !== "websocket") {
      return new Response(null, {
        status: 426,
        headers: { upgrade: "websocket" },
      });
    }
    if (!isAtHome(request.headers.get("origin"), this.origins)) {
      return new Response(null, { status: 403 });
    }
    const [theirs, ours] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(ours);
    this.seat(ours);
    return new Response(null, { status: 101, webSocket: theirs });
  }

  seat(socket, known) {
    const send = (message) => {
      try {
        socket.send(JSON.stringify(message));
      } catch {
        // Gone in this moment. The room hears of it by itself.
      }
    };
    const page = this.pages.join(send, known);
    page.end = () => close(socket, 1001);
    this.sockets.set(socket, page);
  }

  webSocketMessage(socket, text) {
    const page = this.sockets.get(socket);
    if (!page) return close(socket, 1011);
    if (typeof text !== "string" || text.length > MOST_BYTES)
      return close(socket, 1009);
    if (this.isTooMuch("message")) return close(socket, 1008);
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return close(socket, 1007);
    }
    this.pages.heard(page, message);
    this.remember();
  }

  webSocketClose(socket) {
    close(socket, 1000);
    this.webSocketError(socket);
  }

  webSocketError(socket) {
    const page = this.sockets.get(socket);
    this.sockets.delete(socket);
    if (page) this.pages.leave(page);
    this.remember();
  }

  /** So that it is still there after a sleep. It goes when the page goes. */
  remember() {
    const { names } = this.pages;
    for (const [socket, { since, keyboard, yours }] of this.sockets) {
      socket.serializeAttachment({ since, keyboard, yours, names });
    }
  }

  isTooMuch(what) {
    const minute = Math.floor(Date.now() / 60_000);
    if (this.counts.minute !== minute) this.counts = { minute };
    this.counts[what] = (this.counts[what] ?? 0) + 1;
    return this.counts[what] > MOST[what];
  }
}

const reply = ({ reply, status }) => Response.json(reply, { status });

function close(socket, code) {
  try {
    socket.close(code);
  } catch {
    // It was closed already.
  }
}
