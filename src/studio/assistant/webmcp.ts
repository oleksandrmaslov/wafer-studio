// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { RunTool } from "./contract";
import { about, tools } from "./tools.json";

/*
 * WebMCP: the same tools for an assistant that lives in the browser itself.
 *
 * It is not finished, and there are two shapes of it. Chrome and Edge try the
 * first one out (`document.modelContext`), the draft of December 2026 has the
 * second (`window.toolManager`). This takes the newer one if it is there.
 *
 * https://developer.chrome.com/docs/ai/webmcp
 * https://webmachinelearning.github.io/webmcp
 */

type Execute = (
  input: unknown,
  options?: { signal?: AbortSignal },
) => Promise<string>;

interface Registry {
  registerTool?: (
    tool: { name: string; execute: Execute; [key: string]: unknown },
    options: { signal: AbortSignal },
  ) => unknown;
}

/** Offers the tools, and takes them back when the returned function is called. */
export function offerTools(run: RunTool): () => void {
  const stop = new AbortController();
  const { toolManager } = window as { toolManager?: Registry };
  const { modelContext } = document as { modelContext?: Registry };

  // `decide` is not in this list. Only a person takes a proposal.
  for (const tool of tools) {
    const { name, title, description, input: inputSchema, readOnly } = tool;
    const execute: Execute = async (input, options) => {
      const { text } = await run(name, input ?? {}, options?.signal);
      // There is no place for general advice, so it comes with the first read.
      return name === "read_keyboard" ? `${about}\n\n${text}` : text;
    };
    if (toolManager?.registerTool) {
      register(toolManager, {
        name,
        execute,
        naturalLanguageProperties: {
          title,
          description,
          inputSchema,
          outputSchema: { type: "string" },
          annotations: {
            effectHint: readOnly ? "none" : "modifies",
            audienceHint: "user",
          },
        },
      });
    } else if (modelContext?.registerTool) {
      register(modelContext, {
        name,
        title,
        description,
        inputSchema,
        annotations: { readOnlyHint: readOnly },
        execute,
      });
    }
  }

  function register(
    registry: Registry,
    tool: { name: string; execute: Execute; [key: string]: unknown },
  ) {
    try {
      // Rejects when it is taken back, and that is fine.
      Promise.resolve(
        registry.registerTool?.(tool, { signal: stop.signal }),
      ).catch(() => {});
    } catch {
      // A shape we do not know yet. Studio works without it.
    }
  }

  return () => stop.abort();
}
