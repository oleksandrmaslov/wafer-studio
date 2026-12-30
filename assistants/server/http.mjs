// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * MCP over HTTP (Streamable HTTP), as one function from Request to Response.
 * Those are the same in Node and on Cloudflare. It keeps nothing: what an older
 * client said in `initialize` travels in its session id, signed.
 */
import { LEGACY, MODERN, MOST_BYTES, refusal } from "./core.mjs";

/** Who may talk to this from a browser. */
const HOME = "https://oleksandrmaslov.github.io";
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;
/** Where the desktop app lives: macOS and Linux, and Windows. */
const APP = [
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
];

export const isAtHome = (origin, more = []) =>
  origin === HOME ||
  APP.includes(origin) ||
  more.includes(origin) ||
  LOCAL.test(origin);

const NAMED = {
  "tools/call": "name",
  "prompts/get": "name",
  "resources/read": "uri",
};

export function createEndpoint(core, { origins = [] } = {}) {
  return async function answer(request, { signal, onClient } = {}) {
    const origin = request.headers.get("origin");
    if (origin && !isAtHome(origin, origins)) {
      return send(
        refusal(-32600, "This page may not talk to Wafer Studio", 403),
      );
    }
    const shared = origin ? cors(origin) : {};
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: shared });
    }
    if (request.method !== "POST") {
      // No stream to open and no session to end.
      return new Response(null, {
        status: 405,
        headers: { ...shared, allow: "POST" },
      });
    }
    if (
      !/^application\/json\b/i.test(request.headers.get("content-type") ?? "")
    ) {
      return send(refusal(-32600, "Send application/json", 415), shared);
    }
    const body = await read(request);
    if (body === undefined) {
      return send(refusal(-32600, "The message is too large", 413), shared);
    }
    let message;
    try {
      message = JSON.parse(body);
    } catch {
      return send(refusal(-32700, "This is not JSON", 400), shared);
    }

    const version = request.headers.get("mcp-protocol-version");
    const said =
      message?.params?._meta?.["io.modelcontextprotocol/protocolVersion"];
    const isModern = said !== undefined || MODERN.includes(version);
    let session;
    if (isModern) {
      const wrong = mismatch(request.headers, message, version, said);
      if (wrong) {
        const refused = refusal(-32020, `Header mismatch: ${wrong}`, 400);
        if (message.id !== undefined) refused.reply.id = message.id;
        return send(refused, shared);
      }
    } else if (message?.method !== "initialize") {
      const token = request.headers.get("mcp-session-id");
      if (token) {
        session = await unseal(core, token);
        // Made by another run of this server. The client begins again.
        if (!session)
          return send(refusal(-32600, "Unknown session", 404), shared);
      } else if (LEGACY.includes(version)) {
        session = { version, name: "", hasApps: false };
      } else {
        return send(refusal(-32600, "Begin with initialize", 400), shared);
      }
    }

    const done = await core.handle(message, { session, signal, isModern });
    if (done.client?.name) onClient?.(done.client.name);
    if (!done.reply)
      return new Response(null, { status: 202, headers: shared });
    if (done.session) shared["mcp-session-id"] = await seal(core, done.session);
    return done.notes
      ? stream([...done.notes, done.reply], shared)
      : send(done, shared);
  };
}

/** The headers repeat what the body says. If they do not, somebody is lying. */
function mismatch(headers, message, version, said) {
  if (version === null) return "MCP-Protocol-Version is missing";
  if (said !== undefined && said !== version)
    return "MCP-Protocol-Version is not that of the body";
  if (message?.id === undefined) return;
  const method = headers.get("mcp-method");
  if (method !== message.method) return `Mcp-Method is ${method ?? "missing"}`;
  if (!Object.hasOwn(NAMED, message.method)) return;
  const name = plain(headers.get("mcp-name"));
  if (name !== message.params?.[NAMED[message.method]])
    return `Mcp-Name is ${name ?? "missing"}`;
}

/** A header can only carry ASCII, anything else comes as base64. */
function plain(value) {
  const packed = value?.match(/^=\?base64\?(.*)\?=$/)?.[1];
  if (packed === undefined) return value;
  try {
    return new TextDecoder().decode(
      Uint8Array.from(atob(packed), (c) => c.charCodeAt(0)),
    );
  } catch {
    return undefined;
  }
}

async function seal(core, { version, name, hasApps }) {
  const said = JSON.stringify([version, name, hasApps, crypto.randomUUID()]);
  const bytes = new TextEncoder().encode(said);
  const token = [...bytes]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `${token}.${await core.sign(`session ${token}`)}`;
}

async function unseal(core, sealed) {
  const [token, signature] = sealed.split(".");
  if (!signature || signature !== (await core.sign(`session ${token}`))) return;
  const bytes = Uint8Array.from(token.match(/../g), (pair) =>
    parseInt(pair, 16),
  );
  const [version, name, hasApps] = JSON.parse(new TextDecoder().decode(bytes));
  return { version, name, hasApps };
}

/** The body as text, or nothing when it is too large. */
async function read(request) {
  if (Number(request.headers.get("content-length")) > MOST_BYTES) return;
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.byteLength;
    if (size > MOST_BYTES) return;
    text += decoder.decode(part, { stream: true });
  }
  return text + decoder.decode();
}

export const cors = (origin) => ({
  "access-control-allow-origin": origin,
  vary: "Origin",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers":
    "content-type, accept, authorization, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name, last-event-id, x-page, x-key",
  "access-control-expose-headers": "mcp-session-id",
  "access-control-max-age": "600",
  // Older versions of Chrome ask for this before they let a page in.
  "access-control-allow-private-network": "true",
});

const send = ({ reply, status = 200 }, headers = {}) =>
  new Response(JSON.stringify(reply), {
    status,
    headers: {
      ...headers,
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });

const stream = (messages, headers) =>
  new Response(
    messages
      .map((message) => `event: message\ndata: ${JSON.stringify(message)}\n\n`)
      .join(""),
    {
      headers: {
        ...headers,
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        "x-accel-buffering": "no",
      },
    },
  );
