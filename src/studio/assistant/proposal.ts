// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorBinding,
  Keymap,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { bindingEquals } from "../../keyboard/keymapDraft";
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
  /** Layers that are there and get another name. */
  renames?: readonly { layer: number; name: string }[];
  /** Code that comes with it, for the next firmware. */
  code?: {
    own: OwnCode;
    renames: { layer: number; name: string }[];
    needsBuild: boolean;
  };
  state: "waiting" | "taken" | "left" | "replaced";
  /** What changes, layer by layer, as it was when it came. */
  parts: ProposalPart[];
  /** Once it is taken. */
  taken?: {
    /** What it put where. A second undo and redo can give layers new numbers. */
    keys: ReadonlyMap<number, ReadonlyMap<number, BehaviorBinding>>;
    /** The layers that it brought. */
    made: readonly number[];
    own?: OwnCode;
    /** How many steps of undo it is, and how many there were with it. */
    steps: number;
    count: number;
  };
}

/** What a proposal does to one layer. */
export interface ProposalPart {
  /** Its place. New ones come after those that are there. */
  index: number;
  layerId: number;
  name: string;
  isNew: boolean;
  /** What each key does now, and what it would do. */
  keys: { key: number; before?: BehaviorBinding; after: BehaviorBinding }[];
  /** Keys that wait for the next firmware, as they stand in the code. */
  later: { key: number; before?: BehaviorBinding; text: string }[];
}

/** What is left of a proposal on the keyboard, whatever happened since. */
export type Standing =
  | "waiting"
  /** In the draft, and gone when the keyboard is unplugged. */
  | "unsaved"
  | "saved"
  /** Only code, for the next firmware. */
  | "in-code"
  /** Taken, and then undone or changed again. */
  | "undone"
  | "left"
  | "replaced";

export function standingOf(
  studio: Pick<StudioModel, "keymap" | "editor">,
  proposal: Proposal,
): Standing {
  const { state, taken } = proposal;
  if (state !== "taken") return state;
  if (!taken || taken.keys.size === 0) return "in-code";
  let stands = 0;
  let open = 0;
  const { editor, keymap } = studio;
  taken.keys.forEach((keys, layerId) => {
    const layer = keymap?.layers.find(({ id }) => id === layerId);
    keys.forEach((after, key) => {
      const now = layer?.bindings[key];
      if (!now || !bindingEquals(now, after)) return;
      stands += 1;
      if (editor.changed.get(layerId)?.has(key)) open += 1;
    });
  });
  if (stands === 0) return "undone";
  // A new layer is on the keyboard at once, but only for now.
  const isOpen = open > 0 || (taken.made.length > 0 && editor.onTrial);
  return isOpen ? "unsaved" : "saved";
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

/** What it changes, without the keys that do this already. */
export function partsOf(
  studio: Pick<StudioModel, "keymap" | "catalog" | "editor" | "shape" | "own">,
  proposal: Pick<Proposal, "keys" | "newLayers" | "code">,
): ProposalPart[] {
  const { keymap, own } = studio;
  if (!keymap) return [];
  const { changes } = readProposal(studio, proposal.keys, proposal.newLayers);
  const now = new Map(
    own.later.map(({ key, layerId, text }) => [`${layerId}:${key}`, text]),
  );
  return withNewLayers(keymap, proposal.newLayers).layers.flatMap(
    ({ bindings, id, name }, index) => {
      const keys = [...(changes.get(id) ?? [])].flatMap(([key, after]) => {
        const before = bindings[key] as BehaviorBinding | undefined;
        return before && bindingEquals(before, after)
          ? []
          : [{ key, before, after }];
      });
      const later = (proposal.code?.own.later ?? []).flatMap(
        ({ key, layerId, text }) =>
          layerId === id && now.get(`${id}:${key}`) !== text
            ? [{ key, before: bindings[key], text }]
            : [],
      );
      const isNew = isNotYet(id);
      return keys.length + later.length > 0 || isNew
        ? [{ index, layerId: id, name, isNew, keys, later }]
        : [];
    },
  );
}

/** The same, to write or to show. */
export const changesOf = (parts: readonly ProposalPart[]): LayerChanges =>
  new Map(
    parts.map(({ keys, layerId }) => [
      layerId,
      new Map(keys.map(({ after, key }) => [key, after])),
    ]),
  );

export const keyCount = (parts: readonly ProposalPart[]) =>
  parts.reduce((sum, { keys, later }) => sum + keys.length + later.length, 0);

/** "5 keys on 2 layers", for the line under its name. */
export function sumUp({ code, parts }: Pick<Proposal, "code" | "parts">) {
  const count = keyCount(parts);
  const made = parts.filter(({ isNew }) => isNew);
  const keys = `${count} ${count === 1 ? "key" : "keys"}`;
  if (made.length === 1) return `New layer, ${keys}`;
  if (made.length > 1) return `${made.length} new layers, ${keys}`;
  if (count === 0) return code ? "Code" : "Nothing new";
  return parts.length > 1 ? `${keys} on ${parts.length} layers` : keys;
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
