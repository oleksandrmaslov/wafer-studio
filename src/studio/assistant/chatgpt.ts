// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { invoke } from "@tauri-apps/api/core";
import { PORTS } from "./link";
import { ProviderError } from "./problem";

/*
 * "Continue with ChatGPT": the person uses the plan they already have.
 *
 * OpenAI lets open source apps do this when they run on the computer of the
 * person, because what comes back has to be kept there and not in a website
 * (https://developers.openai.com/siwc/token-sharing-open-source). So this page
 * asks a program next to it: the desktop app (`src-tauri/src/plan.rs`), or in a
 * browser the add-on (`assistants/server/plan.mjs`). It never sees a token.
 */

export interface PlanStatus {
  isSignedIn: boolean;
  email?: string | null;
  hasPlan?: boolean;
}

interface Reply {
  status: number;
  text: string;
}

/** The program that has signed in, wherever it runs. */
export interface Door {
  status: () => Promise<PlanStatus>;
  signIn: (signal: AbortSignal) => Promise<PlanStatus>;
  /** False when OpenAI has not confirmed it. */
  signOut: () => Promise<boolean>;
  models: () => Promise<Reply>;
  respond: (body: object, signal: AbortSignal) => Promise<Reply>;
}

/** Where people see what they have used, and set a limit for Studio. */
export const USAGE = "https://chatgpt.com/settings/usage";

export const isDesktop = () => "__TAURI_INTERNALS__" in window;

const failed = (problem: { code?: string; message?: string }) =>
  new ProviderError(
    problem.message ?? "That did not work.",
    problem.code === "again" || problem.code === "plan" ? "sign-in" : undefined,
  );

// ---- The desktop app -------------------------------------------------------------

async function call<T>(
  name: string,
  args?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const stop = () => void invoke("chatgpt_stop");
  signal?.addEventListener("abort", stop);
  try {
    return await invoke<T>(`chatgpt_${name}`, args);
  } catch (problem) {
    throw failed(problem as object);
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}

const reply = ([status, text]: [number, string]): Reply => ({ status, text });

const desktop: Door = {
  status: () => call("status"),
  signIn: (signal) => call("sign_in", undefined, signal),
  signOut: () => call("sign_out"),
  models: async () => reply(await call("models")),
  respond: async (body, signal) =>
    reply(await call("respond", { body }, signal)),
};

// ---- The add-on, for Studio in a browser --------------------------------------------

const SLOT = "wafer.browser";
let own: string | undefined;

/**
 * The name of this browser. Only the browser that has signed in can use it, so
 * that another one on this computer cannot.
 */
function browserKey(): string {
  try {
    own ??= localStorage.getItem(SLOT) ?? undefined;
  } catch {
    // Then it is known until this page is closed.
  }
  if (!own) {
    own = [...crypto.getRandomValues(new Uint8Array(24))]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    try {
      localStorage.setItem(SLOT, own);
    } catch {
      // As above.
    }
  }
  return own;
}

const post = (port: number, what: string, init: RequestInit = {}) =>
  fetch(`http://127.0.0.1:${port}/chatgpt/${what}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-key": browserKey() },
    ...init,
  });

const gone = () =>
  new ProviderError(
    "The add-on is not running any more. Start it and ask again.",
    "sign-in",
  );

interface Line {
  address?: string;
  done?: PlanStatus;
  problem?: { code?: string; message?: string };
}

/** One JSON per line, while they come. */
async function* linesOf(response: Response): AsyncGenerator<Line> {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  while (reader) {
    const { done, value } = await reader.read();
    rest += decoder.decode(value, { stream: !done });
    const lines = rest.split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) if (line) yield JSON.parse(line) as Line;
    if (done) return;
  }
}

function addOn(port: number): Door {
  const ask = async (what: string, init?: RequestInit) => {
    const response = await post(port, what, init).catch((cause: unknown) => {
      if (init?.signal?.aborted) throw cause;
      throw gone();
    });
    const text = await response.text();
    if (!response.ok && text.startsWith('{"problem"')) {
      throw failed((JSON.parse(text) as Line).problem ?? {});
    }
    return { status: response.status, text };
  };
  return {
    status: async () => JSON.parse((await ask("status")).text) as PlanStatus,
    signOut: async () =>
      (JSON.parse((await ask("sign-out")).text) as { isSure: boolean }).isSure,
    models: () => ask("models"),
    respond: (body, signal) =>
      ask("respond", { body: JSON.stringify(body), signal }),
    signIn: async (signal) => {
      // Opened at once. After waiting for anything the browser would block it.
      const side = window.open(
        "about:blank",
        "wafer-chatgpt",
        "width=520,height=760",
      );
      if (!side) {
        throw new ProviderError(
          "The browser did not open the window. Allow it for this page and try again.",
        );
      }
      const response = await post(port, "sign-in", { signal }).catch(() => {
        side.close();
        throw gone();
      });
      for await (const { address, done, problem } of linesOf(response)) {
        if (address) side.location.href = address;
        if (problem) {
          side.close();
          throw failed(problem);
        }
        if (done) return done;
      }
      throw gone();
    },
  };
}

/** True when the person has told the browser not to let us look. */
async function isRefused(): Promise<boolean> {
  try {
    const { state } = await navigator.permissions.query({
      name: "loopback-network" as PermissionName,
    });
    return state === "denied";
  } catch {
    // This browser has no such question.
    return false;
  }
}

let known: Door | undefined;

/**
 * The program that can sign in, if there is one. The first time a browser may
 * ask whether this page can reach the computer, so look only after a click.
 */
export async function findDoor(): Promise<Door | "refused" | undefined> {
  if (isDesktop()) return desktop;
  if (known) {
    const isThere = await known.status().then(
      () => true,
      () => false,
    );
    if (isThere) return known;
    known = undefined;
  }
  for (const port of PORTS) {
    const isThere = await post(port, "status").then(
      ({ ok }) => ok,
      () => false,
    );
    if (isThere) return (known = addOn(port));
    if (port === PORTS[0] && (await isRefused())) return "refused";
  }
  return undefined;
}

// ---- Asking ------------------------------------------------------------------------------

interface Refusal {
  code?: string;
  message?: string;
}

/** In the words that OpenAI asks for where there are some. */
function refused({ code = "", message }: Refusal, status?: number) {
  if (/usage_limit/.test(code)) {
    return new ProviderError(
      "Usage limit reached. Review your plan or this app’s limit in ChatGPT settings.",
      "usage",
    );
  }
  if (/usage_unavailable/.test(code)) {
    return new ProviderError(
      "ChatGPT cannot tell right now what is left of your plan. Try again in a moment.",
    );
  }
  if (/not_eligible/.test(code)) {
    return new ProviderError(
      "This ChatGPT account cannot use its plan in other apps.",
    );
  }
  if (status === 401) {
    return new ProviderError(
      "ChatGPT is not signed in any more. Sign in again.",
      "sign-in",
    );
  }
  if (status === 429) {
    return new ProviderError("That was a lot at once. Try again in a moment.");
  }
  return new ProviderError(
    message ? `ChatGPT: ${message}` : "ChatGPT answered with an error.",
  );
}

function errorIn(text: string): Refusal {
  try {
    const { error, detail } = JSON.parse(text) as {
      error?: Refusal;
      detail?: unknown;
    };
    return (
      error ?? { message: typeof detail === "string" ? detail : undefined }
    );
  } catch {
    return {};
  }
}

export interface PlanModel {
  slug: string;
  name: string;
}

/** In the order of ChatGPT: the first one is what it recommends. */
export async function planModels(door: Door): Promise<PlanModel[]> {
  const { status, text } = await door.models();
  if (status !== 200) throw refused(errorIn(text), status);
  const { models = [] } = JSON.parse(text) as {
    models?: { slug: string; display_name?: string; visibility?: string }[];
  };
  return models
    .filter(({ visibility = "list" }) => visibility === "list")
    .map(({ slug, display_name: name }) => ({ slug, name: name ?? slug }));
}

export interface OutputItem {
  type: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  content?: { type: string; text?: string }[];
}

interface StreamEvent {
  type?: string;
  item?: OutputItem;
  response?: { output?: OutputItem[]; error?: Refusal | null };
  error?: Refusal;
  code?: string;
  message?: string;
}

/** What the model has said and wants to do. The plan only answers in parts. */
export function readStream(text: string): OutputItem[] {
  const items: OutputItem[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data || data === "[DONE]") continue;
    const event = JSON.parse(data) as StreamEvent;
    if (event.type === "response.output_item.done" && event.item) {
      items.push(event.item);
    } else if (event.type === "error") {
      throw refused(event.error ?? event);
    } else if (event.type === "response.failed") {
      throw refused(event.response?.error ?? {});
    } else if (
      event.type === "response.completed" ||
      event.type === "response.incomplete"
    ) {
      const { output = [] } = event.response ?? {};
      return output.length > 0 ? output : items;
    }
  }
  throw new ProviderError("The answer of ChatGPT broke off. Ask again.");
}

export async function askPlan(
  body: object,
  signal: AbortSignal,
): Promise<OutputItem[]> {
  const door = await findDoor();
  if (!door || door === "refused") {
    throw new ProviderError(
      "The add-on that signs in to ChatGPT is not running. Start it and ask again.",
      "sign-in",
    );
  }
  const { status, text } = await door.respond(body, signal);
  if (status !== 200) throw refused(errorIn(text), status);
  return readStream(text);
}
