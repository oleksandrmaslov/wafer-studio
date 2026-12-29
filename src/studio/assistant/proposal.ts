// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorBinding,
  Keymap,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import type { OwnCode } from "../code/own";
import type { LayerChanges } from "../desk";
import { readBindingText } from "../model/keymapFile";
import type { StudioModel } from "../useStudio";

/** One key of a proposal, as the assistant wrote it. */
export interface ProposedKey {
  layer: number;
  key: number;
  binding: string;
}

export interface Proposal {
  id: string;
  title: string;
  why?: string;
  keys: ProposedKey[];
  newLayers: string[];
  /** Code that comes with it, for the next firmware. */
  code?: {
    own: OwnCode;
    renames: { layer: number; name: string }[];
    needsBuild: boolean;
  };
  state: "waiting" | "taken" | "left";
}

/** Layers that do not exist yet need a number to be pointed at. */
export const NOT_YET = 0x7000;

/** The keymap as it would be with the new layers, empty ones at the end. */
export function withNewLayers(keymap: Keymap, names: readonly string[]) {
  return {
    ...keymap,
    layers: [
      ...keymap.layers,
      ...names.map((name, index) => ({
        id: NOT_YET + index,
        name,
        bindings: [] as BehaviorBinding[],
      })),
    ],
  };
}

export const isNotYet = (layerId: number) => layerId >= NOT_YET;

/**
 * Reads what was proposed for the keyboard as it is. Everything that is wrong
 * is said at once, so an assistant can correct it in one go.
 */
export function readProposal(
  studio: Pick<StudioModel, "keymap" | "catalog" | "editor" | "shape">,
  keys: readonly ProposedKey[],
  newLayers: readonly string[],
): { changes: LayerChanges; problems: string[] } {
  const { catalog, editor, shape } = studio;
  const problems: string[] = [];
  const changes = new Map<number, Map<number, BehaviorBinding>>();
  if (!studio.keymap) return { changes, problems: ["No keyboard is open."] };
  if (newLayers.length > studio.keymap.availableLayers) {
    problems.push(
      `The keyboard has room for ${studio.keymap.availableLayers} more layers, not ${newLayers.length}.`,
    );
  }
  const keymap = withNewLayers(studio.keymap, newLayers);
  for (const { layer, key, binding } of keys) {
    const target = keymap.layers[layer];
    const where = `layer ${layer}, key ${key}`;
    if (!target) {
      problems.push(
        `${where}: there is no layer ${layer}. The layers are 0 to ${keymap.layers.length - 1}.`,
      );
      continue;
    }
    if (!shape.keys[key]) {
      problems.push(
        `${where}: there is no such key. The keys are 0 to ${shape.keys.length - 1}.`,
      );
      continue;
    }
    const text = binding.trim().replace(/^(?!&)/, "&");
    const read = readBindingText(text, keymap, catalog);
    if (!read) {
      problems.push(`${where}: cannot read "${text}" for this firmware.`);
      continue;
    }
    // A layer that is only planned has no number the firmware knows.
    const pointsAhead = keymap.layers.some(
      ({ id }) => isNotYet(id) && (read.param1 === id || read.param2 === id),
    );
    const refusal = pointsAhead ? undefined : editor.refusal(read);
    if (refusal) {
      problems.push(`${where}: "${text}" is refused. ${refusal}`);
      continue;
    }
    const layerChanges = changes.get(target.id) ?? new Map();
    layerChanges.set(key, read);
    changes.set(target.id, layerChanges);
  }
  return { changes, problems };
}

/**
 * What a chat without tools sends: a block of JSON somewhere in a text, or a
 * whole .keymap, with or without words around it.
 */
export function findProposal(
  text: string,
): { tool: "propose_keys" | "write_code"; input: object } | undefined {
  const blocks = [...text.matchAll(/```[\w-]*[ \t]*\n?([\s\S]*?)```/g)].map(
    ([, body]) => body,
  );
  const code = [...blocks, text].find((block) =>
    /compatible\s*=\s*"zmk,keymap"/.test(block),
  );
  if (code) {
    return {
      tool: "write_code",
      input: { title: "Code from your chat", keymap: code },
    };
  }
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) blocks.push(text.slice(first, last + 1));
  for (const block of blocks) {
    try {
      const value: unknown = JSON.parse(block);
      if (!value || typeof value !== "object") continue;
      if ("edits" in value || "keymap" in value) {
        return { tool: "write_code", input: value };
      }
      if ("keys" in value) return { tool: "propose_keys", input: value };
    } catch {
      // Not this one.
    }
  }
  return undefined;
}
