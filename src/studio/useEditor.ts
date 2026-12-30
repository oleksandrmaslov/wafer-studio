// Modified by Oleksandr Maslov for Wafer Studio, 2026.
// Based on ZMK Studio, licensed under Apache-2.0.
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import {
  SetLayerBindingResponse,
  SetLayerPropsResponse,
  type BehaviorBinding,
  type Keymap,
  type PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  bindingEquals,
  materializeDraftKeymap,
  planDraftBindings,
  rebaseDraftBindings,
  updateDraftBinding,
  type DraftBindingChange,
  type DraftBindingOverrides,
} from "../keyboard/keymapDraft";
import { call_rpc } from "../rpc/logging";
import {
  explainRefusals,
  FIRST_EXTENDED_KEY,
  LAST_PLAIN_KEY,
  reasonAgainst,
  type Refusal,
} from "./model/firmware";
import { buildCatalog, type BehaviorMap, type Catalog } from "./model/intent";
import {
  addVersion,
  makeVersion,
  readVersions,
  storeVersions,
  type Version,
} from "./model/versions";
import { kb } from "./model/computer";
import { readable } from "./model/view";
import type { Connection } from "./useConnection";
import type { LayerChanges } from "./desk";
import { useHistory, type History } from "./useHistory";

/**
 * Everything the screen needs to know about one keyboard.
 *
 * Three copies of the keymap exist and the person should never have to think
 * about them: what is stored on the keyboard, what the keyboard is using right
 * now, and what is on screen. `changed` is the difference between the first and
 * the last. That is the only thing the interface colours.
 */
export interface Editor {
  isReady: boolean;
  keymap?: Keymap;
  layouts: PhysicalLayout[];
  layoutIndex: number;
  layout?: PhysicalLayout;
  catalog: Catalog;
  history: History;

  /** Not on the keyboard yet, in layer order. */
  pending: DraftBindingChange[];
  /** layerId → positions that would be lost if the keyboard were unplugged. */
  changed: ReadonlyMap<number, ReadonlySet<number>>;
  changedCount: number;
  /** What the keyboard has stored for a layer. */
  before: (layerId: number) => BehaviorBinding[] | undefined;
  /** The keyboard is using something it has not stored. */
  onTrial: boolean;
  isBusy: boolean;
  /** What went wrong and the way out, for people. */
  problem?: string;
  clearProblem: () => void;
  /** Why this keyboard will not take a binding, or nothing when it will. */
  refusal: (binding: BehaviorBinding) => string | undefined;

  write: (
    label: string,
    changes: ReadonlyMap<number, ReadonlyMap<number, BehaviorBinding>>,
  ) => void;
  undo: () => void;
  redo: () => void;
  tryOut: () => Promise<boolean>;
  save: () => Promise<boolean>;
  discardAll: () => Promise<void>;
  resetKeyboard: () => Promise<void>;

  addLayer: (copyFrom?: number) => Promise<number | undefined>;
  /** A layer with its name, its keys and the key that opens it, in one step. */
  /**
   * Layers with everything on them, as one step in undo. `make` gets the ids that
   * the keyboard gave them. Answers with the place of the first one.
   */
  addReadyLayers: (
    label: string,
    names: readonly string[],
    make: (layerIds: readonly number[]) => LayerChanges,
    /** Where a single one goes. Without it they go to the end. */
    at?: number,
  ) => Promise<number | undefined>;
  removeLayer: (index: number) => Promise<void>;
  moveLayer: (from: number, to: number) => Promise<void>;
  renameLayer: (index: number, name: string) => Promise<void>;
  chooseLayout: (index: number) => void;

  versions: Version[];
  keepVersion: (label?: string) => void;
  forgetVersion: (id: string) => void;
}

const key = (layerId: number, position: number) => `${layerId}:${position}`;

/** No keyboard has a key here, so asking about it changes nothing. */
const NOWHERE = 0xffff;

interface Place {
  layerId: number;
  position: number;
}

export function useEditor(connection: Connection): Editor {
  const { conn, device, locked, onUnsavedChanged } = connection;
  const [behaviors, setBehaviors] = useState<BehaviorMap>();
  const [layouts, setLayouts] = useState<PhysicalLayout[]>([]);
  const [layoutIndex, setLayoutIndex] = useState(0);
  const [stored, setStoredState] = useState<Keymap>();
  const [deviceKeymap, setDeviceState] = useState<Keymap>();
  const [draft, setDraftState] = useState<DraftBindingOverrides>({});
  const [unsaved, setUnsaved] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [versions, setVersions] = useState<Version[]>([]);
  const history = useHistory();
  const { clear: clearHistory, run } = history;

  // History entries outlive renders, so they read the newest copy from here.
  const deviceRef = useRef<Keymap>();
  const draftRef = useRef<DraftBindingOverrides>({});
  const storedRef = useRef<Keymap>();
  /** The last plain key it accepts. Undefined: all of them, as far as we know. */
  const lastKeyRef = useRef<number>();
  const setDevice = useCallback((next: Keymap | undefined) => {
    deviceRef.current = next;
    setDeviceState(next);
  }, []);
  const setStored = useCallback((next: Keymap | undefined) => {
    storedRef.current = next;
    setStoredState(next);
  }, []);
  const setDraft = useCallback((next: DraftBindingOverrides) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  const ask = useCallback(
    async (request: Parameters<typeof call_rpc>[1]) => {
      if (!conn) throw new Error("The keyboard is not connected.");
      return call_rpc(conn, request);
    },
    [conn],
  );

  const readKeymap = useCallback(async (): Promise<Keymap> => {
    const response = await ask({ keymap: { getKeymap: true } });
    const next = response.keymap?.getKeymap;
    if (!next) throw new Error("The keyboard did not send its keymap.");
    return next;
  }, [ask]);

  /**
   * Does it take F13 and the keys behind it?
   *
   * A keyboard says it takes them and then refuses, unless it was built for
   * them. ZMK checks the value before the place, so a key that does not exist
   * is enough to find out, and nothing on the keyboard changes.
   */
  const askForLastKey = useCallback(
    async (catalog: Catalog, layerId: number | undefined) => {
      if (catalog.press === undefined || layerId === undefined)
        return undefined;
      const response = await ask({
        keymap: {
          setLayerBinding: {
            layerId,
            keyPosition: NOWHERE,
            binding: {
              behaviorId: catalog.press,
              param1: kb(FIRST_EXTENDED_KEY),
              param2: 0,
            },
          },
        },
      });
      return response.keymap?.setLayerBinding ===
        SetLayerBindingResponse.SET_LAYER_BINDING_RESP_INVALID_PARAMETERS
        ? LAST_PLAIN_KEY
        : undefined;
    },
    [ask],
  );

  const load = useCallback(
    async (isCurrent: () => boolean) => {
      const list = await ask({ behaviors: { listAllBehaviors: true } });
      const map: Record<number, GetBehaviorDetailsResponse> = {};
      for (const behaviorId of list.behaviors?.listAllBehaviors?.behaviors ??
        []) {
        const response = await ask({
          behaviors: { getBehaviorDetails: { behaviorId } },
        });
        const details = response.behaviors?.getBehaviorDetails;
        if (details) map[details.id] = details;
        if (!isCurrent()) return;
      }
      const physical = await ask({ keymap: { getPhysicalLayouts: true } });
      const nextKeymap = await readKeymap();
      const status = await ask({ keymap: { checkUnsavedChanges: true } });
      const lastKey = await askForLastKey(
        buildCatalog(map),
        nextKeymap.layers[0]?.id,
      );
      if (!isCurrent()) return;
      lastKeyRef.current = lastKey;
      const found = physical.keymap?.getPhysicalLayouts;
      setBehaviors(map);
      setLayouts(found?.layouts ?? []);
      setLayoutIndex(found?.activeLayoutIndex ?? 0);
      setDevice(nextKeymap);
      setStored(nextKeymap);
      setUnsaved(status.keymap?.checkUnsavedChanges === true);
    },
    [ask, askForLastKey, readKeymap, setDevice, setStored],
  );

  useEffect(() => {
    setBehaviors(undefined);
    setLayouts([]);
    setDevice(undefined);
    setStored(undefined);
    setDraft({});
    setUnsaved(false);
    setProblem(undefined);
    clearHistory();
    if (!conn || locked) return;
    let current = true;
    load(() => current).catch((cause: unknown) => {
      if (current) setProblem(sentence(cause));
    });
    return () => {
      current = false;
    };
  }, [clearHistory, conn, load, locked, setDevice, setDraft, setStored]);

  useEffect(() => onUnsavedChanged(setUnsaved), [onUnsavedChanged]);

  const catalog = useMemo(() => buildCatalog(behaviors ?? {}), [behaviors]);
  const serial = device?.serial;

  // The first look at a keyboard is worth keeping. It is the only copy of
  // whatever somebody had before they started to change things.
  useEffect(() => {
    if (!serial) {
      setVersions([]);
      return;
    }
    const known = readVersions(serial);
    if (stored && behaviors && known.length === 0) {
      setVersions(
        addVersion(serial, known, makeVersion(stored, catalog, "found")),
      );
    } else {
      setVersions(known);
    }
    // Only when a keyboard has just been read, not after every save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serial, behaviors]);

  const keymap = useMemo(
    () => deviceKeymap && materializeDraftKeymap(deviceKeymap, draft),
    [deviceKeymap, draft],
  );

  const reasonFor = useCallback(
    (binding: BehaviorBinding) =>
      reasonAgainst(binding, catalog.behaviors[binding.behaviorId], {
        keyCount: deviceRef.current?.layers[0]?.bindings.length ?? 0,
        lastKey: lastKeyRef.current,
      }),
    [catalog],
  );

  const explain = useCallback(
    (refusals: readonly Refusal[], kept?: "keyboard" | "firmware") =>
      explainRefusals(refusals, catalog.behaviors, readable, kept),
    [catalog],
  );

  const refusal = useCallback<Editor["refusal"]>(
    (binding) => {
      const reason = reasonFor(binding);
      return reason && explain([{ binding, reason }]);
    },
    [explain, reasonFor],
  );

  /** What it already has on a key is always fine there. */
  const isThere = useCallback(
    ({ layerId, position }: Place, binding: BehaviorBinding) =>
      bindingEquals(
        deviceRef.current?.layers.find(({ id }) => id === layerId)?.bindings[
          position
        ],
        binding,
      ),
    [],
  );

  const plan = useCallback(
    (base: Keymap, overrides: DraftBindingOverrides) =>
      // Whether the keyboard takes a value is looked at separately.
      planDraftBindings(
        base,
        overrides,
        new Set(Object.values(overrides).map(({ behaviorId }) => behaviorId)),
      ),
    [],
  );

  const pending = useMemo(
    () => (deviceKeymap ? plan(deviceKeymap, draft).changes : []),
    [deviceKeymap, draft, plan],
  );

  const { changed, changedCount } = useMemo(() => {
    const map = new Map<number, Set<number>>();
    let count = 0;
    for (const layer of keymap?.layers ?? []) {
      const before = stored?.layers.find(({ id }) => id === layer.id);
      const positions = new Set<number>();
      layer.bindings.forEach((binding, position) => {
        if (!bindingEquals(before?.bindings[position], binding)) {
          positions.add(position);
        }
      });
      if (before && positions.size > 0) {
        map.set(layer.id, positions);
        count += positions.size;
      }
    }
    return { changed: map, changedCount: count };
  }, [keymap, stored]);

  const write = useCallback<Editor["write"]>(
    (label, changes) => {
      const base = deviceRef.current;
      if (!base) return;
      const before = materializeDraftKeymap(base, draftRef.current);
      const steps: {
        id: string;
        layerId: number;
        position: number;
        from: BehaviorBinding;
        to: BehaviorBinding;
      }[] = [];
      changes.forEach((keys, layerId) => {
        const layer = before.layers.find(({ id }) => id === layerId);
        keys.forEach((to, position) => {
          const from = layer?.bindings[position];
          if (from && !bindingEquals(from, to)) {
            steps.push({
              id: key(layerId, position),
              layerId,
              position,
              from,
              to,
            });
          }
        });
      });
      if (steps.length === 0) return;

      const refusedIn = (which: "from" | "to") =>
        steps.flatMap((step) => {
          const binding = step[which];
          if (isThere(step, binding)) return [];
          const reason = reasonFor(binding);
          return reason ? [{ step, binding, reason }] : [];
        });
      const refused = refusedIn("to");
      setProblem(refused.length > 0 ? explain(refused) : undefined);
      // Two keys that change places: half of it would lose one of them.
      const isSwap =
        steps.length === 2 &&
        refused.some(({ binding }) =>
          steps.some(({ from }) => bindingEquals(from, binding)),
        );
      const wanted = isSwap
        ? []
        : steps.filter((step) => !refused.some((other) => other.step === step));
      if (wanted.length === 0) return;

      const put = (which: "from" | "to") => {
        const current = deviceRef.current;
        if (!current) return;
        const closed = refusedIn(which);
        const open = wanted.filter(
          (step) => !closed.some((other) => other.step === step),
        );
        setDraft(
          open.reduce(
            (next, step) =>
              updateDraftBinding(
                current,
                next,
                { layerId: step.layerId, keyPosition: step.position },
                step[which],
              ),
            draftRef.current,
          ),
        );
        const stuck = closed.filter(({ step }) => wanted.includes(step));
        if (stuck.length === 0) return;
        // The board goes on showing what the keyboard really has there.
        const isStored = stuck.every(({ step, binding }) =>
          bindingEquals(
            storedRef.current?.layers.find(({ id }) => id === step.layerId)
              ?.bindings[step.position],
            binding,
          ),
        );
        const sentence = explain(stuck, isStored ? "keyboard" : "firmware");
        if (open.length === 0) throw new Error(sentence);
        setProblem(sentence);
      };
      void run({ label, redo: () => put("to"), undo: () => put("from") });
    },
    [explain, isThere, reasonFor, run, setDraft],
  );

  /** Sends what is on screen. The keyboard uses it at once but keeps nothing. */
  const send = useCallback(async () => {
    const intent = draftRef.current;
    if (Object.keys(intent).length === 0) return;
    // Read again right before writing, so a change made somewhere else in the
    // meantime is noticed instead of overwritten.
    const seen = deviceRef.current;
    const latest = await readKeymap();
    const wanted = seen ? plan(seen, intent) : { changes: [], errors: [] };
    const moved = wanted.changes.some((change) => {
      const now = latest.layers.find(({ id }) => id === change.layerId)
        ?.bindings[change.keyPosition];
      return (
        !bindingEquals(now, change.before) && !bindingEquals(now, change.after)
      );
    });
    setDevice(latest);
    setDraft(rebaseDraftBindings(latest, draftRef.current));
    if (moved) {
      throw new Error(
        "The keyboard was changed somewhere else. The board shows the new state. Look at it and save again.",
      );
    }
    const ready = plan(latest, rebaseDraftBindings(latest, intent));
    if (ready.errors.length > 0) throw new Error(ready.errors[0]);

    const refused: (Refusal & { change: DraftBindingChange })[] = [];
    try {
      for (const change of ready.changes) {
        const binding = change.after;
        const known = reasonFor(binding);
        if (known) {
          refused.push({ change, binding, reason: known });
          continue;
        }
        const response = await ask({
          keymap: {
            setLayerBinding: {
              layerId: change.layerId,
              keyPosition: change.keyPosition,
              binding,
            },
          },
        });
        switch (response.keymap?.setLayerBinding) {
          case SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK:
            break;
          case SetLayerBindingResponse.SET_LAYER_BINDING_RESP_INVALID_BEHAVIOR:
            refused.push({ change, binding, reason: "missing" });
            break;
          case SetLayerBindingResponse.SET_LAYER_BINDING_RESP_INVALID_PARAMETERS: {
            const reason =
              reasonAgainst(binding, catalog.behaviors[binding.behaviorId], {
                keyCount: latest.layers[0]?.bindings.length ?? 0,
                lastKey: LAST_PLAIN_KEY,
              }) ?? "value";
            // Next time it is known before anything is sent.
            if (reason === "usage") lastKeyRef.current = LAST_PLAIN_KEY;
            refused.push({ change, binding, reason });
            break;
          }
          default:
            throw new Error(
              `The keyboard could not change key ${change.keyPosition + 1} on ${change.layerName}. What is not on it yet is still here.`,
            );
        }
      }
    } finally {
      const after = await readKeymap();
      const left = { ...rebaseDraftBindings(after, draftRef.current) };
      // A refused key goes back to what the keyboard has, or the board would
      // show something that can never be true. A newer change of it stays.
      for (const { change, binding } of refused) {
        const location = key(change.layerId, change.keyPosition);
        if (bindingEquals(left[location], binding)) delete left[location];
      }
      setDevice(after);
      setDraft(left);
    }
    if (refused.length > 0) {
      setProblem(
        `${explain(refused)} ${refused.length === 1 ? "The key is" : "These keys are"} as before.`,
      );
    }
  }, [ask, catalog, explain, plan, readKeymap, reasonFor, setDevice, setDraft]);

  const guard = useCallback(
    async (job: () => Promise<void>): Promise<boolean> => {
      setIsBusy(true);
      setProblem(undefined);
      try {
        await job();
        return true;
      } catch (cause) {
        setProblem(sentence(cause));
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [],
  );

  const checkUnsaved = useCallback(async () => {
    const response = await ask({ keymap: { checkUnsavedChanges: true } });
    setUnsaved(response.keymap?.checkUnsavedChanges === true);
  }, [ask]);

  const tryOut = useCallback(
    () =>
      guard(async () => {
        await send();
        await checkUnsaved();
      }),
    [checkUnsaved, guard, send],
  );

  const remember = useCallback(
    (next: Keymap, kind: Version["kind"], label?: string) => {
      if (!serial) return;
      setVersions((current) =>
        addVersion(serial, current, makeVersion(next, catalog, kind, label)),
      );
    },
    [catalog, serial],
  );

  const save = useCallback(
    () =>
      guard(async () => {
        await send();
        const response = await ask({ keymap: { saveChanges: true } });
        if (!response.keymap?.saveChanges?.ok) {
          throw new Error(
            "The keyboard could not store the keymap. It still uses it until you unplug it.",
          );
        }
        setUnsaved(false);
        const now = deviceRef.current;
        setStored(now);
        if (now) remember(now, "saved");
      }),
    [ask, guard, remember, send, setStored],
  );

  const reload = useCallback(async () => {
    // The shape may go back as well, and the keys lie in its order.
    const physical = await ask({ keymap: { getPhysicalLayouts: true } });
    const next = await readKeymap();
    setLayoutIndex(physical.keymap?.getPhysicalLayouts?.activeLayoutIndex ?? 0);
    setDevice(next);
    setStored(next);
    setDraft({});
    setUnsaved(false);
    clearHistory();
  }, [ask, clearHistory, readKeymap, setDevice, setDraft, setStored]);

  const discardAll = useCallback(async () => {
    await guard(async () => {
      if (unsaved) await ask({ keymap: { discardChanges: true } });
      await reload();
    });
  }, [ask, guard, reload, unsaved]);

  const resetKeyboard = useCallback(async () => {
    await guard(async () => {
      if (stored) remember(stored, "kept", "Before the reset");
      await ask({ core: { resetSettings: true } });
      await reload();
    });
  }, [ask, guard, reload, remember, stored]);

  // ---- Layers -------------------------------------------------------------
  //
  // The protocol changes layers on the keyboard at once. Key changes that are
  // still only on screen are filed under the layer's id, not its place, so they
  // survive all of this and nothing has to be locked while they exist.

  const place = useCallback(
    (change: (layers: Keymap["layers"]) => Keymap["layers"], spare: number) => {
      const next = (keymap: Keymap): Keymap => ({
        ...keymap,
        layers: change(keymap.layers),
        availableLayers: keymap.availableLayers + spare,
      });
      if (deviceRef.current) setDevice(next(deviceRef.current));
      if (storedRef.current) setStored(next(storedRef.current));
      setUnsaved(true);
    },
    [setDevice, setStored],
  );

  const removeAt = useCallback(
    async (index: number) => {
      const id = deviceRef.current?.layers[index]?.id;
      const response = await ask({
        keymap: { removeLayer: { layerIndex: index } },
      });
      if (!response.keymap?.removeLayer?.ok) {
        throw new Error("The keyboard could not remove this layer.");
      }
      setDraft(
        Object.fromEntries(
          Object.entries(draftRef.current).filter(
            ([location]) => !location.startsWith(`${id}:`),
          ),
        ),
      );
      place((layers) => layers.filter((_, at) => at !== index), 1);
    },
    [ask, place, setDraft],
  );

  const insertAt = useCallback(
    (layer: Keymap["layers"][number], index: number) =>
      place(
        (layers) => [...layers.slice(0, index), layer, ...layers.slice(index)],
        -1,
      ),
    [place],
  );

  const restoreAt = useCallback(
    async (layerId: number, index: number) => {
      const response = await ask({
        keymap: { restoreLayer: { layerId, atIndex: index } },
      });
      const layer = response.keymap?.restoreLayer?.ok;
      if (!layer)
        throw new Error("The keyboard could not bring this layer back.");
      insertAt(layer, index);
    },
    [ask, insertAt],
  );

  const addLayer = useCallback<Editor["addLayer"]>(
    async (copyFrom) => {
      let added: number | undefined;
      const source =
        copyFrom === undefined ? undefined : keymap?.layers[copyFrom];
      await guard(async () => {
        let id: number | undefined;
        await run({
          label: "adding a layer",
          redo: async () => {
            const response = await ask({ keymap: { addLayer: {} } });
            const layer = response.keymap?.addLayer?.ok?.layer;
            if (!layer)
              throw new Error("The keyboard has no room for another layer.");
            id = layer.id;
            added = deviceRef.current?.layers.length ?? 0;
            insertAt(layer, added);
          },
          undo: async () => {
            const at =
              deviceRef.current?.layers.findIndex((layer) => layer.id === id) ??
              -1;
            if (at >= 0) await removeAt(at);
          },
        });
        if (source && id !== undefined) {
          write(
            "copying the layer",
            new Map([
              [
                id,
                new Map(
                  source.bindings.map((binding, position) => [
                    position,
                    binding,
                  ]),
                ),
              ],
            ]),
          );
        }
      });
      return added;
    },
    [ask, guard, insertAt, keymap, removeAt, run, write],
  );

  const moveTo = useCallback(
    async (startIndex: number, destIndex: number) => {
      const response = await ask({
        keymap: { moveLayer: { startIndex, destIndex } },
      });
      if (!response.keymap?.moveLayer?.ok) {
        throw new Error("The keyboard could not move this layer.");
      }
      place((layers) => {
        const next = [...layers];
        const [layer] = next.splice(startIndex, 1);
        next.splice(destIndex, 0, layer);
        return next;
      }, 0);
    },
    [ask, place],
  );

  const addReadyLayers = useCallback<Editor["addReadyLayers"]>(
    async (label, names, make, at) => {
      let added: number[] = [];
      let before: DraftBindingOverrides = {};
      const whereIs = (id: number | undefined) =>
        deviceRef.current?.layers.findIndex((layer) => layer.id === id) ?? -1;
      const takeBack = async () => {
        for (const id of [...added].reverse()) {
          const at = whereIs(id);
          if (at >= 0) await removeAt(at);
        }
        setDraft(before);
      };
      const addOne = async (name: string) => {
        const response = await ask({ keymap: { addLayer: {} } });
        const layer = response.keymap?.addLayer?.ok?.layer;
        if (!layer) {
          throw new Error("The keyboard has no room for another layer.");
        }
        added.push(layer.id);
        const isNamed =
          (
            await ask({
              keymap: { setLayerProps: { layerId: layer.id, name } },
            })
          ).keymap?.setLayerProps ===
          SetLayerPropsResponse.SET_LAYER_PROPS_RESP_OK;
        insertAt(
          isNamed ? { ...layer, name } : layer,
          deviceRef.current?.layers.length ?? 0,
        );
        return layer;
      };
      await guard(() =>
        run({
          label,
          redo: async () => {
            before = draftRef.current;
            added = [];
            const layers: Keymap["layers"] = [];
            try {
              for (const name of names) layers.push(await addOne(name));
              const last = (deviceRef.current?.layers.length ?? 1) - 1;
              if (at !== undefined && at < last) await moveTo(last, at);
            } catch (error) {
              // All of them or none, half of a set would open nothing.
              await takeBack();
              throw error;
            }
            const base = deviceRef.current;
            if (!base) return;
            let next = draftRef.current;
            const wanted = new Map(make(added));
            const { through } = catalog;
            for (const layer of layers) {
              // The room of a removed layer still has its old keys in it.
              const own = new Map(wanted.get(layer.id));
              layer.bindings.forEach(({ behaviorId }, position) => {
                if (through === undefined || own.has(position)) return;
                if (behaviorId === 0 || behaviorId === through) return;
                own.set(position, {
                  behaviorId: through,
                  param1: 0,
                  param2: 0,
                });
              });
              wanted.set(layer.id, own);
            }
            wanted.forEach((keys, layerId) =>
              keys.forEach((binding, keyPosition) => {
                if (reasonFor(binding)) return;
                next = updateDraftBinding(
                  base,
                  next,
                  { layerId, keyPosition },
                  binding,
                );
              }),
            );
            setDraft(next);
          },
          undo: takeBack,
        }),
      );
      const first = whereIs(added[0]);
      return first < 0 ? undefined : first;
    },
    [ask, catalog, guard, insertAt, moveTo, reasonFor, removeAt, run, setDraft],
  );

  const removeLayer = useCallback<Editor["removeLayer"]>(
    async (index) => {
      const layer = deviceRef.current?.layers[index];
      if (!layer) return;
      const kept = Object.fromEntries(
        Object.entries(draftRef.current).filter(([location]) =>
          location.startsWith(`${layer.id}:`),
        ),
      );
      await guard(() =>
        run({
          label: `removing ${layer.name || "the layer"}`,
          redo: () => removeAt(index),
          undo: async () => {
            await restoreAt(layer.id, index);
            setDraft({ ...draftRef.current, ...kept });
          },
        }),
      );
    },
    [guard, removeAt, restoreAt, run, setDraft],
  );

  const moveLayer = useCallback<Editor["moveLayer"]>(
    async (from, to) => {
      if (from === to) return;
      await guard(() =>
        run({
          label: "moving the layer",
          redo: () => moveTo(from, to),
          undo: () => moveTo(to, from),
        }),
      );
    },
    [guard, moveTo, run],
  );

  const renameLayer = useCallback<Editor["renameLayer"]>(
    async (index, name) => {
      const layer = deviceRef.current?.layers[index];
      if (!layer || layer.name === name) return;
      const rename = async (next: string) => {
        const response = await ask({
          keymap: { setLayerProps: { layerId: layer.id, name: next } },
        });
        if (
          response.keymap?.setLayerProps !==
          SetLayerPropsResponse.SET_LAYER_PROPS_RESP_OK
        ) {
          throw new Error("The keyboard did not accept this name.");
        }
        place(
          (layers) =>
            layers.map((entry) =>
              entry.id === layer.id ? { ...entry, name: next } : entry,
            ),
          0,
        );
      };
      const old = layer.name;
      await guard(() =>
        run({
          label: "renaming the layer",
          redo: () => rename(name),
          undo: () => rename(old),
        }),
      );
    },
    [ask, guard, place, run],
  );

  const chooseLayout = useCallback<Editor["chooseLayout"]>(
    (index) => {
      const before = layoutIndex;
      const choose = async (next: number) => {
        // The keyboard moves every key to its new place. It can only do that
        // with changes it knows about.
        await send();
        const response = await ask({
          keymap: { setActivePhysicalLayout: next },
        });
        const updated = response.keymap?.setActivePhysicalLayout?.ok;
        if (!updated)
          throw new Error("The keyboard did not accept this shape.");
        setLayoutIndex(next);
        setDevice(updated);
        setStored(updated);
        setUnsaved(true);
      };
      void guard(() =>
        run({
          label: "changing the shape",
          redo: () => choose(index),
          undo: () => choose(before),
        }),
      );
    },
    [ask, guard, layoutIndex, run, send, setDevice, setStored],
  );

  const keepVersion = useCallback(
    (label?: string) => {
      if (keymap) remember(keymap, "kept", label);
    },
    [keymap, remember],
  );

  const forgetVersion = useCallback(
    (id: string) => {
      if (!serial) return;
      setVersions((current) => {
        const next = current.filter((version) => version.id !== id);
        storeVersions(serial, next);
        return next;
      });
    },
    [serial],
  );

  return {
    isReady: Boolean(keymap && behaviors && layouts[layoutIndex]),
    keymap,
    layouts,
    layoutIndex,
    layout: layouts[layoutIndex],
    catalog,
    history,
    pending,
    changed,
    changedCount,
    before: useCallback(
      (layerId: number) =>
        stored?.layers.find(({ id }) => id === layerId)?.bindings,
      [stored],
    ),
    onTrial: unsaved,
    isBusy,
    problem,
    clearProblem: useCallback(() => setProblem(undefined), []),
    refusal,
    write,
    undo: () => void guard(history.undo),
    redo: () => void guard(history.redo),
    tryOut,
    save,
    discardAll,
    resetKeyboard,
    addLayer,
    addReadyLayers,
    removeLayer,
    moveLayer,
    renameLayer,
    chooseLayout,
    versions,
    keepVersion,
    forgetVersion,
  };
}

function sentence(cause: unknown): string {
  return cause instanceof Error && cause.message
    ? cause.message
    : "The keyboard answered with an unknown error.";
}
