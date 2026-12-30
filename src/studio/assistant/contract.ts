// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/**
 * What every assistant can do with Studio, wherever it runs: in the panel, in
 * the browser, or in ChatGPT and Claude through `assistants/`. The tools are in
 * `tools.json`, once, for all of them.
 *
 * The rule: an assistant proposes. Only the person takes, and only the person
 * saves.
 */

/** One key of the picture that a chat can draw. Units are keys, not pixels. */
export interface BoardPictureKey {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, around rx and ry. */
  r?: number;
  rx?: number;
  ry?: number;
  main: string;
  sub?: string;
  /** Part of the proposal. */
  changed?: boolean;
  /** Part of what `show_keys` points at. */
  lit?: boolean;
}

export interface BoardPicture {
  keyboard: string;
  width: number;
  height: number;
  /** Only the layers that matter for this answer, the first one is open. */
  layers: { name: string; number: number; keys: BoardPictureKey[] }[];
  proposal?: {
    id: string;
    title: string;
    why?: string;
    count: number;
    state: "waiting" | "taken" | "left";
    /** Some of it only works after a new firmware. */
    needsBuild?: boolean;
  };
  /** The lines that change in the file, with a few around them. */
  code?: {
    file: string;
    rows: {
      kind: "same" | "add" | "del" | "gap";
      /** From 1, in the new file. */
      line?: number;
      text: string;
    }[];
    added: number;
    removed: number;
  };
  say?: string;
}

export interface ToolResult {
  /** What the model reads. */
  text: string;
  /** What a chat can draw. */
  board?: BoardPicture;
  isError?: boolean;
}

export type RunTool = (
  name: string,
  input: unknown,
  signal?: AbortSignal,
) => Promise<ToolResult>;
