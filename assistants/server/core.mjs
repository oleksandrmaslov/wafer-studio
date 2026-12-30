// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * The protocol, and nothing else: one message in, one answer out. No sockets
 * and no files here, so stdio, HTTP and the relay on Cloudflare all use it.
 *
 * MCP has two ways to begin. Up to 2025-11-25 a client says once who it is
 * (`initialize`). From 2026-07-28 on it says so with every request (`_meta`),
 * and nothing is remembered between two of them. Both work here.
 *
 * https://modelcontextprotocol.io/specification/2026-07-28
 * https://github.com/modelcontextprotocol/ext-apps (the board in the chat)
 */
import { PROMPTS, writePrompt } from "./prompts.mjs";

export const MODERN = ["2026-07-28"];
export const LEGACY = ["2025-11-25", "2025-06-18"];
export const BOARD_URI = "ui://wafer-studio/board";
/** No message is larger than this, in either direction. */
export const MOST_BYTES = 1_000_000;

const BOARD_TYPE = "text/html;profile=mcp-app";
const APPS = "io.modelcontextprotocol/ui";
const VERSION = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES = "io.modelcontextprotocol/clientCapabilities";
const CLIENT = "io.modelcontextprotocol/clientInfo";
const SERVER = "io.modelcontextprotocol/serverInfo";
const TICKET = "io.github.oleksandrmaslov/ticket";
const HOUR = 3_600_000;
const CALLS_A_MINUTE = 120;

/** How programs call themselves, and how people call them. */
const NAMES = {
  "claude-ai": "Claude",
  "claude-code": "Claude Code",
  "openai-mcp": "ChatGPT",
  "codex-mcp-client": "Codex",
};

class Refusal extends Error {
  constructor(code, message, { data, status = 200 } = {}) {
    super(message);
    Object.assign(this, { code, data, status });
  }
}

const isObject = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `spec` is tools.json, `board` the page of the board, `call` runs a tool in
 * Studio, `key` is a secret of this server for its signatures.
 */
export function createCore({ spec, board, version, key, call }) {
  // Every chat loads it again, and a fifth of it is only there to be read.
  const slim = board.replace(/^ +/gm, "");
  const info = {
    name: "wafer-studio",
    title: "Wafer Studio",
    version,
    websiteUrl: "https://oleksandrmaslov.github.io/wafer-studio/",
    icons: [
      {
        src: "https://oleksandrmaslov.github.io/wafer-studio/wafer-mark.png",
        mimeType: "image/png",
        sizes: ["512x512"],
      },
    ],
  };
  const capabilities = {
    tools: {},
    prompts: {},
    resources: {},
    extensions: { [APPS]: {} },
  };
  const tools = new Map(
    [...spec.tools, spec.decide].map((tool) => [tool.name, tool]),
  );
  let minute = 0;
  let calls = 0;

  function describe(tool) {
    const isDecide = tool === spec.decide;
    return {
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: tool.input,
      annotations: {
        title: tool.title,
        readOnlyHint: tool.readOnly === true,
        destructiveHint: false,
        openWorldHint: false,
      },
      ...((tool.board || isDecide) && {
        _meta: {
          ui: {
            resourceUri: BOARD_URI,
            // Only the board may call it, the model does not even see it.
            visibility: isDecide ? ["app"] : ["model", "app"],
          },
        },
      }),
    };
  }

  async function runTool(params, client, signal) {
    const { name, arguments: input = {} } = params;
    const tool = tools.get(name);
    if (!tool || (tool === spec.decide && !client.hasApps)) {
      throw new Refusal(-32602, `Unknown tool: ${name}`);
    }
    const wrong = check(tool.input, input, "");
    if (wrong)
      return answer({ text: `${wrong}. Nothing was done.`, isError: true });

    const now = Math.floor(Date.now() / 60_000);
    if (now !== minute) [minute, calls] = [now, 0];
    if (++calls > CALLS_A_MINUTE) {
      return answer({ text: "Too many calls. Wait a minute.", isError: true });
    }

    if (tool !== spec.decide)
      return answer(await call(name, input, { signal }), client);

    // Some hosts could show `decide` to the model all the same. It takes a
    // ticket that only the board gets, so a model cannot take its own proposal.
    const dot = input.proposal.lastIndexOf("~");
    const id = input.proposal.slice(0, Math.max(dot, 0));
    if (!id || input.proposal !== (await ticketFor(id))) {
      return answer({
        text: "Only the person can take or leave a proposal: with the buttons on the board, or in Wafer Studio.",
        isError: true,
      });
    }
    const decision = { proposal: id, take: input.take };
    return answer(await call(name, decision, { signal }), client);
  }

  /** From what Studio says to what a chat gets. */
  async function answer({ text, board, isError }, client) {
    const result = { content: [{ type: "text", text }] };
    if (isError) result.isError = true;
    // Only for chats that can draw. The words are in it once more, because
    // Codex and Claude Code give the model this part and leave out the other.
    if (board && client?.hasApps) {
      result.structuredContent = { text, ...board };
      if (board.proposal?.state === "waiting") {
        result._meta = { [TICKET]: await ticketFor(board.proposal.id) };
      }
    }
    return result;
  }

  const signer = crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  /** A short signature that only this server can make. */
  async function sign(what) {
    const bytes = await crypto.subtle.sign(
      "HMAC",
      await signer,
      new TextEncoder().encode(what),
    );
    return btoa(String.fromCharCode(...new Uint8Array(bytes).slice(0, 18)))
      .replaceAll("+", "-")
      .replaceAll("/", "_");
  }
  const ticketFor = async (id) => `${id}~${await sign(`proposal ${id}`)}`;

  const methods = {
    "server/discover": () => ({
      supportedVersions: MODERN,
      capabilities,
      instructions: spec.about,
      ttlMs: HOUR,
      cacheScope: "public",
    }),
    "tools/list": (_, client) => ({
      tools: [...spec.tools, ...(client.hasApps ? [spec.decide] : [])].map(
        describe,
      ),
      ttlMs: HOUR,
      // Not the same for everybody: `decide` is only for chats with a board.
      cacheScope: "private",
    }),
    "tools/call": runTool,
    "prompts/list": () => ({
      prompts: PROMPTS.map(({ write: _, ...prompt }) => prompt),
      ttlMs: HOUR,
      cacheScope: "public",
    }),
    "prompts/get": (params) => {
      const written = writePrompt(params.name, params.arguments);
      if (written.wrong) throw new Refusal(-32602, written.wrong);
      return written;
    },
    "resources/list": () => ({
      resources: [
        {
          uri: BOARD_URI,
          name: "board",
          title: "The keyboard",
          description: "Draws a keyboard in the chat, and what is proposed.",
          mimeType: BOARD_TYPE,
        },
      ],
      ttlMs: HOUR,
      cacheScope: "public",
    }),
    "resources/templates/list": () => ({
      resourceTemplates: [],
      ttlMs: HOUR,
      cacheScope: "public",
    }),
    "resources/read": ({ uri }, client) => {
      if (uri !== BOARD_URI) {
        const code = client.isModern ? -32602 : -32002;
        throw new Refusal(code, `Resource not found: ${uri}`);
      }
      const ui = {
        prefersBorder: true,
        // It loads nothing and talks to nobody.
        csp: { connectDomains: [], resourceDomains: [] },
        // For the button that copies new code.
        permissions: { clipboardWrite: {} },
      };
      return {
        contents: [{ uri, mimeType: BOARD_TYPE, text: slim, _meta: { ui } }],
        ttlMs: HOUR,
        cacheScope: "public",
      };
    },
  };

  function initialize(params) {
    const asked = params.protocolVersion;
    const session = {
      version: LEGACY.includes(asked) ? asked : LEGACY[0],
      ...whois(params.clientInfo, params.capabilities),
    };
    return {
      session,
      result: {
        protocolVersion: session.version,
        capabilities,
        serverInfo: info,
        instructions: spec.about,
      },
    };
  }

  /** Who asks, by what a request of 2026-07-28 says about itself. */
  function introduced(meta) {
    const asked = meta?.[VERSION];
    if (typeof asked !== "string" || !isObject(meta[CAPABILITIES])) {
      throw new Refusal(-32602, `_meta needs ${VERSION} and ${CAPABILITIES}`, {
        status: 400,
      });
    }
    if (!MODERN.includes(asked)) {
      throw new Refusal(-32022, "Unsupported protocol version", {
        data: { supported: [...MODERN, ...LEGACY], requested: asked },
        status: 400,
      });
    }
    return { isModern: true, ...whois(meta[CLIENT], meta[CAPABILITIES]) };
  }

  /**
   * One message. `session` is what `initialize` gave back, for the older
   * revisions. Gives back the reply, and what a transport has to know: the
   * HTTP status, a new session, who asked, and notifications to send first.
   */
  async function handle(message, { session, signal, isModern } = {}) {
    if (!isObject(message) || message.jsonrpc !== "2.0") {
      return refuse(
        undefined,
        new Refusal(-32600, "Not a JSON-RPC 2.0 message", { status: 400 }),
      );
    }
    const { id, method, params = {} } = message;
    // Answers and notifications want nothing back.
    if (typeof method !== "string" || id === undefined) return {};
    if (typeof id !== "string" && !Number.isInteger(id)) {
      return refuse(
        undefined,
        new Refusal(-32600, "The id is a string or a whole number", {
          status: 400,
        }),
      );
    }

    let client;
    try {
      if (!isObject(params)) throw new Refusal(-32602, "params is an object");
      isModern ||=
        params._meta?.[VERSION] !== undefined || method === "server/discover";
      if (isModern) {
        client = introduced(params._meta);
        if (method === "subscriptions/listen") return { ...listen(id), client };
      } else if (method === "initialize") {
        const { session, result } = initialize(params);
        return {
          reply: { jsonrpc: "2.0", id, result },
          session,
          client: session,
        };
      } else if (method === "ping") {
        return { reply: { jsonrpc: "2.0", id, result: {} } };
      } else if (session?.version) {
        client = session;
      } else {
        throw new Refusal(
          -32602,
          `Begin with initialize, or send ${VERSION} in _meta`,
          {
            status: 400,
          },
        );
      }

      const isKnown = Object.hasOwn(methods, method);
      if (!isKnown || (method === "server/discover" && !isModern)) {
        throw new Refusal(-32601, `Method not found: ${method}`, {
          status: isModern ? 404 : 200,
        });
      }
      const result = await methods[method](params, client, signal);
      if (signal?.aborted) return { client };
      return {
        reply: { jsonrpc: "2.0", id, result: dress(result, isModern) },
        client,
      };
    } catch (error) {
      if (signal?.aborted) return { client };
      return { ...refuse(id, error), client };
    }
  }

  /** What only the newer revision has, the older ones never see. */
  function dress(result, isModern) {
    if (!isModern) {
      const { ttlMs: _, cacheScope: __, ...rest } = result;
      return rest;
    }
    const _meta = { ...result._meta, [SERVER]: info };
    return { resultType: "complete", ...result, _meta };
  }

  /** There is never news about the lists, so say so and close at once. */
  function listen(id) {
    const _meta = { "io.modelcontextprotocol/subscriptionId": id };
    return {
      notes: [
        {
          jsonrpc: "2.0",
          method: "notifications/subscriptions/acknowledged",
          params: { _meta, notifications: {} },
        },
      ],
      reply: { jsonrpc: "2.0", id, result: dress({ _meta }, true) },
    };
  }

  return { handle, sign };
}

/** The answer to something that is not possible. */
export function refuse(id, error) {
  const isRefusal = error instanceof Refusal;
  const { code, data } = isRefusal ? error : { code: -32603 };
  const message = isRefusal ? error.message : "Something went wrong";
  return {
    reply: {
      jsonrpc: "2.0",
      ...(id !== undefined && { id }),
      error: { code, message, ...(data && { data }) },
    },
    status: isRefusal ? error.status : 500,
  };
}

export const refusal = (code, message, status) =>
  refuse(undefined, new Refusal(code, message, { status }));

function whois(client, capabilities) {
  const id = typeof client?.name === "string" ? client.name.slice(0, 60) : "";
  const title =
    typeof client?.title === "string" ? client.title.slice(0, 60) : "";
  const apps = capabilities?.extensions?.[APPS];
  return {
    name: Object.hasOwn(NAMES, id) ? NAMES[id] : title || id,
    hasApps:
      isObject(apps) &&
      (!Array.isArray(apps.mimeTypes) || apps.mimeTypes.includes(BOARD_TYPE)),
  };
}

/**
 * Is the input what the tool takes? Says what is wrong in words, so that the
 * model can correct it. Knows the part of JSON Schema that tools.json uses.
 */
export function check(schema, value, path) {
  const at = path || "The input";
  if (schema.type === "object") {
    if (!isObject(value)) return `${at} has to be an object`;
    for (const name of schema.required ?? []) {
      if (value[name] === undefined)
        return `${path && `${path}.`}${name} is missing`;
    }
    for (const [name, inner] of Object.entries(value)) {
      const known =
        Object.hasOwn(schema.properties, name) && schema.properties[name];
      if (!known) return `${at} has no "${name.slice(0, 40)}"`;
      const wrong = check(known, inner, path ? `${path}.${name}` : name);
      if (wrong) return wrong;
    }
  } else if (schema.type === "array") {
    if (!Array.isArray(value)) return `${at} has to be a list`;
    if (value.length < (schema.minItems ?? 0)) return `${at} is too short`;
    if (value.length > (schema.maxItems ?? 1000)) return `${at} is too long`;
    for (const [index, inner] of value.entries()) {
      const wrong = check(schema.items, inner, `${path}[${index}]`);
      if (wrong) return wrong;
    }
  } else if (schema.type === "integer") {
    if (!Number.isInteger(value)) return `${at} has to be a whole number`;
    if (value < (schema.minimum ?? -Infinity))
      return `${at} is at least ${schema.minimum}`;
    if (value > (schema.maximum ?? Infinity))
      return `${at} is at most ${schema.maximum}`;
  } else if (typeof value !== schema.type) {
    return `${at} has to be a ${schema.type}`;
  } else if (schema.enum && !schema.enum.includes(value)) {
    return `${at} is one of ${schema.enum.join(", ")}`;
  }
}
