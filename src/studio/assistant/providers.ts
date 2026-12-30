// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { askPlan, type OutputItem } from "./chatgpt";
import type { RunTool } from "./contract";
import { ProviderError } from "./problem";
import contract from "./tools.json";

/**
 * Who answers in the panel. Studio has no server and no account: a question goes
 * straight from this computer to the one the person chose, with their own key or
 * the plan they already have.
 */

export interface Message {
  role: "user" | "assistant";
  text: string;
}

export interface Question {
  system: string;
  messages: readonly Message[];
  run: RunTool;
  onText?: (text: string) => void;
  signal: AbortSignal;
}

/** Whose account answers. It is always the person's own, Studio has none. */
export type AccountId =
  | "chatgpt"
  | "openrouter"
  | "claude"
  | "openai"
  | "gemini"
  | "local"
  | "other";

export interface Account {
  id: AccountId;
  name: string;
  /** Where it talks the way OpenAI does. The others have their own. */
  base?: string;
  /** How a key begins, and where people get one. */
  key?: { like: string; from: string };
}

export const ACCOUNTS: readonly Account[] = [
  { id: "chatgpt", name: "ChatGPT" },
  {
    id: "openrouter",
    name: "OpenRouter",
    base: "https://openrouter.ai/api/v1",
  },
  {
    id: "claude",
    name: "Claude",
    key: { like: "sk-ant-…", from: "https://platform.claude.com" },
  },
  {
    id: "openai",
    name: "OpenAI",
    key: { like: "sk-…", from: "https://platform.openai.com/api-keys" },
  },
  {
    id: "gemini",
    name: "Gemini",
    base: "https://generativelanguage.googleapis.com/v1beta/openai",
    key: { like: "AIza…", from: "https://aistudio.google.com/apikey" },
  },
  { id: "local", name: "On this computer", base: "http://localhost:11434/v1" },
  { id: "other", name: "Another model" },
];

/** Who the person chose, with what they gave. */
export interface Choice {
  id: AccountId | "page";
  name: string;
  key: string;
  base?: string;
  model: string;
  models: string[];
  /** For people, where the models have better names than these. */
  names?: Record<string, string>;
  /** Also after the window is closed. */
  isKept: boolean;
}

export interface Provider {
  /** Who it is, for people. */
  name: string;
  ask: (question: Question) => Promise<string>;
}

const TOOLS = contract.tools;
/** Reading, proposing, correcting and explaining fit well into this. */
const MOST_ROUNDS = 8;

export { ProviderError };

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return {};
  }
};

async function fetchJson<T>(
  url: string,
  init: RequestInit,
  name: string,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (cause) {
    if (init.signal?.aborted) throw cause;
    throw new ProviderError(`${name} cannot be reached from here.`);
  }
  const answer: unknown = await response.json().catch(() => ({}));
  // Google puts its errors into a list.
  const body = (Array.isArray(answer) ? answer[0] : answer) as {
    error?: { message?: string };
  };
  if (response.ok) return answer as T;
  const reason = body.error?.message;
  if (response.status === 401 || response.status === 403) {
    throw new ProviderError(`${name} does not accept this key.`);
  }
  if (response.status === 429) {
    throw new ProviderError(
      `${name} says it is too much right now, or the account has no credit left.`,
    );
  }
  throw new ProviderError(
    reason ? `${name}: ${reason}` : `${name} answered with an error.`,
  );
}

// ---- Claude, inside a page on claude.ai --------------------------------------------

interface Sample {
  (
    input: { role: "user" | "assistant"; content: string }[],
    options: {
      onText?: (part: { text: string }) => void;
      signal: AbortSignal;
      cache: false;
      tools: {
        name: string;
        description: string;
        inputSchema: unknown;
        execute: (input: unknown) => Promise<unknown>;
      }[];
    },
  ): Promise<{ text: string }>;
}
interface PageHost {
  claude?: { use?: (name: string) => Promise<unknown> };
}

/** Only there when Studio runs as a page on claude.ai. No key is needed then. */
export async function findPageClaude(): Promise<Provider | undefined> {
  const { claude } = window as Window & PageHost;
  if (!claude?.use) return undefined;
  const sample = (await claude
    .use("sample")
    .catch(() => null)) as Sample | null;
  if (!sample) return undefined;
  return {
    name: "Claude",
    ask: async ({ system, messages, run, onText, signal }) => {
      const [first, ...rest] = messages;
      try {
        const { text } = await sample(
          [
            { role: "user", content: `${system}\n\n${first.text}` },
            ...rest.map(({ role, text: content }) => ({ role, content })),
          ],
          {
            onText: ({ text: part }) => onText?.(part),
            signal,
            cache: false,
            tools: TOOLS.map(({ name, description, input }) => ({
              name,
              description,
              inputSchema: input,
              execute: async (value) => (await run(name, value, signal)).text,
            })),
          },
        );
        return text;
      } catch (cause) {
        const { code, message } = cause as { code?: string; message?: string };
        if (signal.aborted) throw cause;
        throw new ProviderError(
          code === "not_granted"
            ? "Claude was not allowed to answer on this page."
            : code === "rate_limited"
              ? "That was a lot at once. Try again in a moment."
              : message || "Claude could not answer.",
        );
      }
    },
  };
}

// ---- Claude, with an own key -----------------------------------------------------------

type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: string };

const CLAUDE = "https://api.anthropic.com/v1";
const claudeHeaders = (key: string) => ({
  "content-type": "application/json",
  "x-api-key": key,
  "anthropic-version": "2023-06-01",
  // The key is the person's own and stays in their browser.
  "anthropic-dangerous-direct-browser-access": "true",
});

export function claudeWithKey(key: string, model: string): Provider {
  return {
    name: "Claude",
    ask: async ({ system, messages, run, onText, signal }) => {
      const talk: { role: string; content: unknown }[] = messages.map(
        ({ role, text }) => ({ role, content: text }),
      );
      for (let round = 0; round < MOST_ROUNDS; round++) {
        const answer = await fetchJson<{
          content: Block[];
          stop_reason: string;
        }>(
          `${CLAUDE}/messages`,
          {
            method: "POST",
            headers: claudeHeaders(key),
            signal,
            body: JSON.stringify({
              model,
              max_tokens: 8000,
              system,
              messages: talk,
              tools: TOOLS.map(({ name, description, input }) => ({
                name,
                description,
                input_schema: input,
              })),
            }),
          },
          "Claude",
        );
        const text = answer.content
          .flatMap((block) =>
            block.type === "text" && "text" in block ? [block.text] : [],
          )
          .join("\n");
        if (text) onText?.(text);
        const calls = answer.content.flatMap((block) =>
          block.type === "tool_use" && "id" in block ? [block] : [],
        );
        if (calls.length === 0) return text;
        talk.push({ role: "assistant", content: answer.content });
        const results = [];
        for (const call of calls) {
          const result = await run(call.name, call.input, signal);
          results.push({
            type: "tool_result",
            tool_use_id: call.id,
            content: result.text,
            is_error: result.isError || undefined,
          });
        }
        talk.push({ role: "user", content: results });
      }
      throw new ProviderError("Claude did not come to an end. Ask again.");
    },
  };
}

// ---- OpenAI, with an own key or with the plan of ChatGPT -----------------------------

const OPENAI = "https://api.openai.com/v1";
const openAiHeaders = (key: string) => ({
  "content-type": "application/json",
  authorization: `Bearer ${key}`,
});

/** Both talk the same way. Only who carries it there is different. */
function responses(
  name: string,
  model: string,
  send: (body: object, signal: AbortSignal) => Promise<OutputItem[]>,
): Provider {
  return {
    name,
    ask: async ({ system, messages, run, onText, signal }) => {
      const talk: unknown[] = messages.map(({ role, text }) => ({
        role,
        content: text,
      }));
      for (let round = 0; round < MOST_ROUNDS; round++) {
        const output = await send(
          {
            model,
            instructions: system,
            input: talk,
            // Nothing of this has to stay on their side.
            store: false,
            include: ["reasoning.encrypted_content"],
            tools: TOOLS.map(({ name: tool, description, input }) => ({
              type: "function",
              name: tool,
              description,
              parameters: input,
              strict: false,
            })),
          },
          signal,
        );
        const text = output
          .flatMap(({ content }) => content ?? [])
          .flatMap((part) => (part.type === "output_text" ? [part.text] : []))
          .join("\n");
        if (text) onText?.(text);
        const calls = output.filter(({ type }) => type === "function_call");
        if (calls.length === 0) return text;
        talk.push(...output);
        for (const call of calls) {
          const result = await run(
            call.name ?? "",
            parsed(call.arguments ?? ""),
            signal,
          );
          talk.push({
            type: "function_call_output",
            call_id: call.call_id,
            output: result.text,
          });
        }
      }
      throw new ProviderError(`${name} did not come to an end. Ask again.`);
    },
  };
}

export const openAiWithKey = (key: string, model: string): Provider =>
  responses("OpenAI", model, async (body, signal) => {
    const { output } = await fetchJson<{ output: OutputItem[] }>(
      `${OPENAI}/responses`,
      {
        method: "POST",
        headers: openAiHeaders(key),
        signal,
        body: JSON.stringify(body),
      },
      "OpenAI",
    );
    return output;
  });

export const chatGptPlan = (model: string): Provider =>
  responses("ChatGPT", model, askPlan);

// ---- Everybody who talks the way OpenAI's older interface does ---------------------------------

interface ChatMessage {
  role: string;
  content?: string | null;
  tool_calls?: {
    id: string;
    function: { name: string; arguments: string };
  }[];
}

const withKey = (key: string): Record<string, string> => ({
  "content-type": "application/json",
  ...(key && { authorization: `Bearer ${key}` }),
});

export function compatible({
  base = "",
  key,
  model,
  name,
}: Pick<Choice, "base" | "key" | "model" | "name">): Provider {
  return {
    name,
    ask: async ({ system, messages, run, onText, signal }) => {
      const talk: (ChatMessage | { role: "tool" })[] = [
        { role: "system", content: system },
        ...messages.map(({ role, text }) => ({ role, content: text })),
      ];
      for (let round = 0; round < MOST_ROUNDS; round++) {
        const answer = await fetchJson<{
          choices?: { message: ChatMessage }[];
        }>(
          `${base}/chat/completions`,
          {
            method: "POST",
            headers: withKey(key),
            signal,
            body: JSON.stringify({
              model,
              messages: talk,
              tools: TOOLS.map(({ name: tool, description, input }) => ({
                type: "function",
                function: { name: tool, description, parameters: input },
              })),
            }),
          },
          name,
        );
        const message = answer.choices?.[0]?.message;
        if (!message) throw new ProviderError(`${name} gave no answer.`);
        const text = message.content ?? "";
        if (text) onText?.(text);
        const calls = message.tool_calls ?? [];
        if (calls.length === 0) return text;
        // As it came: some put things in it that they want to see again.
        talk.push(message);
        for (const call of calls) {
          const result = await run(
            call.function.name,
            parsed(call.function.arguments),
            signal,
          );
          talk.push({
            role: "tool",
            tool_call_id: call.id,
            content: result.text,
          } as { role: "tool" });
        }
      }
      throw new ProviderError(`${name} did not come to an end. Ask again.`);
    },
  };
}

export function providerFor(
  choice: Choice,
  page: Provider | undefined,
): Provider | undefined {
  if (choice.id === "page") return page;
  if (choice.id === "claude") return claudeWithKey(choice.key, choice.model);
  if (choice.id === "chatgpt") return chatGptPlan(choice.model);
  if (choice.id === "openai") return openAiWithKey(choice.key, choice.model);
  return compatible(choice);
}

// ---- Which model ----------------------------------------------------------------------------

/**
 * Models come and go within months, so Studio asks for the list and does not
 * carry a name. The one in the middle is quick and good enough for a keymap.
 */
export async function listModels(
  { id, base, name }: Pick<Account, "id" | "base" | "name">,
  key: string,
  signal?: AbortSignal,
): Promise<string[]> {
  if (id !== "claude" && id !== "openai") {
    const { data = [] } = await fetchJson<{
      data?: { id: string; supported_parameters?: string[] }[];
    }>(`${base}/models`, { headers: withKey(key), signal }, name);
    const models = data
      // OpenRouter says which ones can use tools. Without them nothing works.
      .filter((model) => model.supported_parameters?.includes("tools") ?? true)
      .map((model) => model.id.replace(/^models\//, ""))
      .filter(
        (model) =>
          !/embed|image|audio|tts|whisper|moderation|imagen|veo|rerank/i.test(
            model,
          ),
      );
    return favourite(
      models,
      /sonnet/,
      /gemini-[\d.]+-flash$/,
      /gpt-\d/,
      /qwen3|gpt-oss/,
    );
  }
  if (id === "claude") {
    const { data } = await fetchJson<{ data: { id: string }[] }>(
      `${CLAUDE}/models?limit=100`,
      { headers: claudeHeaders(key), signal },
      "Claude",
    );
    return favourite(
      data.map((model) => model.id),
      /sonnet/,
    );
  }
  const { data } = await fetchJson<{ data: { id: string; created: number }[] }>(
    `${OPENAI}/models`,
    { headers: openAiHeaders(key), signal },
    "OpenAI",
  );
  const talking = data
    .filter(
      (model) =>
        /^gpt-\d/.test(model.id) &&
        !/audio|image|realtime|live|transcribe|tts|search|instruct|codex|\d{4}-\d\d-\d\d/.test(
          model.id,
        ),
    )
    .sort((left, right) => right.created - left.created)
    .map((model) => model.id);
  return favourite(talking, /sol|terra|mini/);
}

/** The first one that fits goes to the top. The person can take any other. */
const favourite = (models: string[], ...patterns: RegExp[]) => {
  const first = patterns
    .map((pattern) => models.find((model) => pattern.test(model)))
    .find(Boolean);
  return first ? [first, ...models.filter((model) => model !== first)] : models;
};
