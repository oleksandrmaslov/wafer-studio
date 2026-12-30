// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { RunTool, ToolResult } from "./contract";

/*
 * The way from this page to Claude and ChatGPT.
 *
 * On this computer each chat starts a small server of its own (`assistants/`)
 * on one of five ports, and this page talks to all of them. A chat on the web
 * cannot reach a page, so there both meet at a relay. Either way the page only
 * answers questions, and `run` decides what they can do.
 */

export interface LinkState {
  /**
   * `lost` means it was connected before, or that another window of Studio has
   * taken over. It goes on looking in both cases.
   */
  state: "searching" | "connected" | "lost";
  /** Who is there, by the name people know: Claude, ChatGPT. */
  clients: string[];
  /**
   * The browser does not let this page reach this computer. The person has to
   * allow it in the settings of the site, next to the address.
   */
  isBlocked?: boolean;
}

export interface Hello {
  /** Shown to the chat when two windows are open. */
  keyboard: string;
}

export interface LinkOptions {
  run: RunTool;
  hello: () => Hello;
  onState: (state: LinkState) => void;
}

export interface RelayOptions extends LinkOptions {
  /** Of the relay: https://wafer-relay.example.workers.dev */
  url: string;
  /** From `makeSecret`. Who has it can ask questions here. */
  secret: string;
}

/** What a server says. Everything else is ignored. */
interface Incoming {
  type?: unknown;
  page?: unknown;
  yours?: unknown;
  names?: unknown;
  call?: unknown;
  name?: unknown;
  input?: unknown;
  port?: unknown;
}

// The browser tests use their own ports, like the add-on they start.
const testPorts: string | undefined = import.meta.env?.VITE_WAFER_STUDIO_PORTS;
export const PORTS = testPorts
  ? testPorts.split(",").map(Number)
  : [47310, 47311, 47312, 47313, 47314];
/** A server gives a sign of life every 15 seconds. */
const SILENT_MS = 50_000;
const PING_MS = 30_000;
/** How often to look for a chat while there is none. */
const LOOK_MS = 2_000;
/** How long somebody may think about the question of the browser. */
const ASK_MS = 60_000;
/** Of two windows the one that was opened last has the word. */
const SINCE = Date.now();

/** 192 random bits, for the address of the relay. */
export function makeSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

/** What goes into the chat: the address of the relay for one person. */
export function relayAddress(url: string, secret: string): string {
  return `${url.trim().replace(/\/+$/, "")}/s/${secret}/mcp`;
}

/** One connection to one server, whatever carries it. */
class Line {
  /** Unknown until the server has said it. */
  isMine?: boolean;
  clients: string[] = [];
  private running = new Map<string, AbortController>();
  private said?: string;
  private options: LinkOptions;
  private send: (message: object) => void;
  private changed: () => void;

  constructor(
    options: LinkOptions,
    send: (message: object) => void,
    changed: () => void,
  ) {
    this.options = options;
    this.send = send;
    this.changed = changed;
  }

  /** Says who is here, and again only when that changed. */
  greet() {
    const { keyboard } = this.options.hello();
    if (keyboard === this.said) return;
    this.said = keyboard;
    this.send({ keyboard, since: SINCE });
  }

  heard(message: Incoming) {
    if (message.type === "turn") {
      this.isMine = message.yours === true;
      this.changed();
    } else if (message.type === "clients" && Array.isArray(message.names)) {
      this.clients = message.names.filter((name) => typeof name === "string");
      this.changed();
    } else if (message.type === "cancel") {
      this.running.get(String(message.call))?.abort();
    } else if (message.type === "call" && typeof message.name === "string") {
      void this.answer(String(message.call), message.name, message.input);
    }
    this.greet();
  }

  private async answer(call: string, name: string, input: unknown) {
    const stop = new AbortController();
    this.running.set(call, stop);
    this.send({ got: call });
    let result: ToolResult;
    try {
      result = await this.options.run(name, input, stop.signal);
    } catch (error) {
      const why = error instanceof Error ? error.message : "";
      result = { text: `That did not work. ${why}`.trim(), isError: true };
    }
    this.running.delete(call);
    if (!stop.signal.aborted) this.send({ call, result });
  }

  close() {
    for (const stop of this.running.values()) stop.abort();
    this.running.clear();
  }
}

/** Reports a state once, and knows the difference between never and no more. */
function reporter(onState: LinkOptions["onState"]) {
  let wasConnected = false;
  let last = "";
  return (lines: Line[], isBlocked = false) => {
    const isConnected = lines.some((line) => line.isMine);
    wasConnected ||= lines.some((line) => line.isMine !== undefined);
    const state: LinkState = {
      state: isConnected ? "connected" : wasConnected ? "lost" : "searching",
      clients: isConnected
        ? [...new Set(lines.flatMap((line) => line.clients))]
        : [],
      ...(isBlocked && { isBlocked }),
    };
    const now = JSON.stringify(state);
    if (now === last) return;
    last = now;
    onState(state);
  };
}

/**
 * Talks to the chats on this computer: Claude Desktop, ChatGPT, Codex, Claude
 * Code. A browser writes every closed door into its console and nobody can turn
 * that off, so this usually knocks at the first door only. A new server
 * tells the others, and they tell this page.
 */
export function connectLocal(options: LinkOptions): () => void {
  const doors = new Map<
    number,
    { source: EventSource; line?: Line; close: () => void }
  >();
  const report = reporter(options.onState);
  let isStopped = false;
  let isBlocked = false;
  let isLooking = false;
  let round = 0;
  let timer = 0;
  let lastLook = 0;

  const lines = () =>
    [...doors.values()].flatMap(({ line }) => (line ? [line] : []));
  const changed = () => {
    if (!isStopped) report(lines(), isBlocked);
  };

  function knock(port: number) {
    if (isStopped || doors.has(port)) return;
    const base = `http://127.0.0.1:${port}/page`;
    const source = new EventSource(base);
    let heardAt = Date.now();
    const watch = window.setInterval(() => {
      if (Date.now() - heardAt > SILENT_MS) close();
    }, PING_MS);
    const door = { source, line: undefined as Line | undefined, close };
    doors.set(port, door);

    function close() {
      source.close();
      window.clearInterval(watch);
      if (doors.get(port) !== door) return;
      doors.delete(port);
      if (!door.line) return;
      door.line.close();
      changed();
      // Not at once: a server with too many windows lets one go for each that comes,
      // and without a pause they would push each other out all the time.
      round = 0;
      again();
    }

    source.onerror = close;
    source.onmessage = (event) => {
      heardAt = Date.now();
      const message = parse(event.data);
      if (!message) return;
      if (message.type === "welcome") {
        const headers = {
          "content-type": "application/json",
          "x-page": String(message.page),
        };
        const post = async (what: object) => {
          const body = JSON.stringify(what);
          try {
            const reply = await fetch(base, { method: "POST", headers, body });
            if (reply.status === 413 && "call" in what) {
              const text = "The answer was too long for the chat.";
              void post({ call: what.call, result: { text, isError: true } });
            }
          } catch {
            // The stream breaks as well then, and that is noticed.
          }
        };
        door.line = new Line(options, (what) => void post(what), changed);
        // One is here, so others may be. Later ones are announced.
        if (lines().length === 1) PORTS.forEach(knock);
      } else if (message.type === "neighbour") {
        if (PORTS.includes(Number(message.port))) knock(Number(message.port));
      }
      door.line?.heard(message);
    };
  }

  function look() {
    window.clearTimeout(timer);
    if (isStopped || !isLooking || lines().length) return;
    lastLook = Date.now();
    // The others once a minute, in case the first one is in use.
    if (round % 30 === 0) PORTS.forEach(knock);
    else knock(PORTS[0]);
    round += 1;
    again();
  }

  /** The add-on waits four seconds for a page on the first tool call. */
  function again() {
    window.clearTimeout(timer);
    if (!isStopped) timer = window.setTimeout(look, LOOK_MS);
  }

  /** Somebody comes back to this window, perhaps from the chat. */
  function back() {
    const isRecent = Date.now() - lastLook < 1_000;
    if (document.hidden || isRecent) return;
    round = 0;
    look();
  }

  const forget = permission((state) => {
    window.clearTimeout(timer);
    isBlocked = state === "denied";
    isLooking = state === "granted";
    changed();
    if (isBlocked) return;
    round = 0;
    if (isLooking) {
      look();
    } else {
      // One door is enough for the question. The answer comes back here.
      knock(PORTS[0]);
    }
  });

  changed();
  document.addEventListener("visibilitychange", back);
  window.addEventListener("focus", back);

  return () => {
    isStopped = true;
    forget();
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", back);
    window.removeEventListener("focus", back);
    for (const door of [...doors.values()]) door.close();
  };
}

/**
 * Chrome asks before a website may reach programs on the computer. It should
 * only ask when somebody has just clicked here, not when the page opens, and
 * not twice. Calls `then` with "prompt" when it is time to ask, and with the
 * answer when there is one. No answer counts as no.
 */
function permission(then: (state: PermissionState) => void): () => void {
  let status: PermissionStatus | undefined;
  let isOver = false;
  let timer = 0;
  const events = ["pointerdown", "keydown"] as const;
  const untouch = () =>
    events.forEach((name) => window.removeEventListener(name, ask));
  const changed = () => {
    window.clearTimeout(timer);
    if (status && status.state !== "prompt") then(status.state);
  };
  function ask() {
    untouch();
    then("prompt");
    timer = window.setTimeout(() => then("denied"), ASK_MS);
  }

  // The desktop app and a copy on this computer are no strangers here.
  const isHere =
    location.protocol !== "https:" ||
    /(^|\.)localhost$/.test(location.hostname);

  void (async () => {
    try {
      if (!isHere) {
        status = await navigator.permissions.query({
          name: "loopback-network" as PermissionName,
        });
        status.addEventListener("change", changed);
      }
    } catch {
      // This browser has no such question.
    }
    if (isOver) return;
    if (status?.state !== "prompt") then(status?.state ?? "granted");
    else if (navigator.userActivation?.isActive) ask();
    else events.forEach((name) => window.addEventListener(name, ask));
  })();

  return () => {
    isOver = true;
    window.clearTimeout(timer);
    status?.removeEventListener("change", changed);
    untouch();
  };
}

/** Talks to chats on the web and on the phone, through a relay. */
export function connectRelay(options: RelayOptions): () => void {
  const report = reporter(options.onState);
  const address = relayAddress(options.url, options.secret)
    .replace(/^http/, "ws")
    .replace(/mcp$/, "page");
  let socket: WebSocket | undefined;
  let line: Line | undefined;
  let isStopped = false;
  let tries = 0;
  let timer = 0;
  let ping = 0;
  let isAlive = true;

  const changed = () => {
    if (!isStopped) report(line ? [line] : []);
  };

  function open() {
    window.clearTimeout(timer);
    if (isStopped || socket) return;
    let own: WebSocket;
    try {
      own = socket = new WebSocket(address);
    } catch {
      // Not an address. The settings can say so, there is nothing to wait for.
      return;
    }
    own.onopen = () => {
      line = new Line(options, (what) => own.send(pack(what)), changed);
      line.greet();
      isAlive = true;
      ping = window.setInterval(() => {
        // The relay answers this in its sleep. No answer: the line is dead.
        if (!isAlive) return own.close();
        isAlive = false;
        own.send("ping");
        line?.greet();
      }, PING_MS);
    };
    own.onmessage = (event) => {
      isAlive = true;
      const message = parse(event.data);
      // Only a relay that speaks our language is one. Then start fresh.
      if (message?.type === "turn") tries = 0;
      if (message) line?.heard(message);
    };
    own.onclose = () => {
      window.clearInterval(ping);
      line?.close();
      socket = line = undefined;
      changed();
      if (isStopped) return;
      const pause = Math.min(1_000 * 2 ** tries++, 60_000);
      timer = window.setTimeout(open, pause * (0.7 + Math.random() * 0.6));
    };
  }

  function back() {
    if (document.hidden || socket) return;
    tries = 0;
    open();
  }

  changed();
  open();
  window.addEventListener("online", back);
  document.addEventListener("visibilitychange", back);

  return () => {
    isStopped = true;
    window.clearTimeout(timer);
    window.removeEventListener("online", back);
    document.removeEventListener("visibilitychange", back);
    socket?.close(1000);
  };
}

/** The relay cuts the line at a megabyte, so stay under it. */
function pack(what: object): string {
  const text = JSON.stringify(what);
  if (text.length < 900_000 || !("call" in what)) return text;
  const result = {
    text: "The answer was too long for the chat.",
    isError: true,
  };
  return JSON.stringify({ call: what.call, result });
}

function parse(data: unknown): Incoming | undefined {
  try {
    const message: unknown = JSON.parse(String(data));
    if (typeof message === "object" && message !== null) return message;
  } catch {
    // "pong", or somebody else's words.
  }
  return undefined;
}
