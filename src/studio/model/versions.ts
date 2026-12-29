// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorBinding,
  Keymap,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { normalizeName } from "../../behaviors/behaviorKinds";
import type { Catalog } from "./intent";

/**
 * A way back.
 *
 * Studio keeps a copy of the keymap each time it is saved and the first time a
 * keyboard is seen. The copies stay in this browser. Behaviors are kept by name
 * and layers by order, because the numbers behind both can change when the
 * firmware is built again, and that is exactly when somebody needs the copy.
 */
export type VersionKind = "found" | "saved" | "kept" | "file";

type StoredKey = readonly [name: string, param1: number, param2: number];

export interface Version {
  id: string;
  at: number;
  kind: VersionKind;
  label?: string;
  layers: { name: string; keys: StoredKey[] }[];
}

const LIMIT = 24;
const storageKey = (device: string) => `wafer.versions.${device}`;

function takesLayer(catalog: Catalog, behaviorId: number): boolean {
  return Boolean(
    catalog.behaviors[behaviorId]?.metadata.some(({ param1 }) =>
      param1.some(({ layerId }) => layerId !== undefined),
    ),
  );
}

export function makeVersion(
  keymap: Keymap,
  catalog: Catalog,
  kind: VersionKind,
  label?: string,
): Version {
  const at = Date.now();
  return {
    id: `${at.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    at,
    kind,
    label,
    layers: keymap.layers.map(({ name, bindings }) => ({
      name,
      keys: bindings.map(({ behaviorId, param1, param2 }) => [
        catalog.behaviors[behaviorId]?.displayName ?? `#${behaviorId}`,
        takesLayer(catalog, behaviorId)
          ? keymap.layers.findIndex(({ id }) => id === param1)
          : param1,
        param2,
      ]),
    })),
  };
}

export function readVersions(device: string): Version[] {
  try {
    const raw = localStorage.getItem(storageKey(device));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as Version[]) : [];
  } catch {
    return [];
  }
}

const same = (left: Version, right: Version) =>
  JSON.stringify(left.layers) === JSON.stringify(right.layers);

/** Newest first. The first copy ever made is never pushed out. */
export function addVersion(
  device: string,
  versions: Version[],
  version: Version,
): Version[] {
  if (versions[0] && same(versions[0], version) && version.kind !== "kept") {
    return versions;
  }
  const all = [version, ...versions];
  const next =
    all.length > LIMIT
      ? [...all.slice(0, LIMIT - 1), all[all.length - 1]]
      : all;
  storeVersions(device, next);
  return next;
}

export function storeVersions(device: string, versions: Version[]) {
  try {
    localStorage.setItem(storageKey(device), JSON.stringify(versions));
  } catch {
    // Private windows and full storage: this session still has its copies.
  }
}

/** What would change per layer id if this version came back. */
export function changesTo(
  version: Version,
  keymap: Keymap,
  catalog: Catalog,
): { changes: Map<number, Map<number, BehaviorBinding>>; missing: string[] } {
  const ids = new Map<string, number>();
  for (const behavior of Object.values(catalog.behaviors)) {
    ids.set(normalizeName(behavior.displayName), behavior.id);
  }
  const missing = new Set<string>();
  const changes = new Map<number, Map<number, BehaviorBinding>>();

  version.layers.forEach((stored, index) => {
    const layer = keymap.layers[index];
    if (!layer) {
      missing.add(stored.name || `Layer ${index + 1}`);
      return;
    }
    const keys = new Map<number, BehaviorBinding>();
    stored.keys.forEach(([name, first, param2], position) => {
      const current = layer.bindings[position];
      if (!current) return;
      const behaviorId = ids.get(normalizeName(name));
      if (behaviorId === undefined) {
        missing.add(name);
        return;
      }
      const param1 = takesLayer(catalog, behaviorId)
        ? keymap.layers[first]?.id
        : first;
      if (param1 === undefined) return;
      if (
        current.behaviorId !== behaviorId ||
        current.param1 !== param1 ||
        current.param2 !== param2
      ) {
        keys.set(position, { behaviorId, param1, param2 });
      }
    });
    if (keys.size > 0) changes.set(layer.id, keys);
  });
  return { changes, missing: [...missing] };
}
