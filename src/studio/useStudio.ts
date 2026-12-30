// Modified by Oleksandr Maslov for Wafer Studio, 2026.
// Based on ZMK Studio, licensed under Apache-2.0.
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorBinding,
  Keymap,
  PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  useSyncExternalStore,
} from "react";
import { mirrorPosition, mirrorUsage } from "../keyboard/mirror";
import {
  isModifierCode,
  readingOrder,
  stepPosition,
  usageForCode,
} from "../keyboard/typeThrough";
import {
  createSixtyFixture,
  createWaferFixture,
  createWaferMockFixture,
  type MockDeviceFixture,
} from "../rpc/mockFixtures";
import { BOARDS, createBoardFixture } from "../boards";
import { fixtureOf } from "../layouts/fixture";
import type { Opened } from "../layouts";
import { createMockRpcTransport } from "../rpc/mockTransport";
import { boardShape, neighbour, type BoardShape } from "./geometry";
import {
  charsForUsage,
  isModifierUsage,
  kb,
  legendForUsage,
  usageForChar,
} from "./model/computer";
import {
  holdOf,
  tapOf,
  withHold,
  withTap,
  writeIntent,
  type Intent,
} from "./model/intent";
import { writeFiles, type Files } from "./code/files";
import { NOT_YET } from "./assistant/proposal";
import { findIn } from "./firmware/found";
import { useFirmware } from "./firmware/useFirmware";
import { useNewFirmware } from "./firmware/useNewFirmware";
import {
  NOTHING,
  readOwn,
  splitSource,
  refsIn,
  refsOf,
  storeOwn,
  takenOver,
  type OwnCode,
} from "./code/own";
import { aroundConfig, includesIn, readBeside } from "./code/beside";
import { patchConf, patchKeymap } from "./code/patch";
import {
  countRecipeChanges,
  onRecipeChange,
  readRecipes,
} from "./workshop/model";
import { isSpot, tunedKeys } from "./workshop/tuning";
import { sayTuned, viewLater } from "./code/later";
import { useGitHub } from "./github/useGitHub";
import { readKeymapFile } from "./model/keymapFile";
import {
  check,
  findOnKeyboard,
  read,
  resolve,
  type Finding,
  type Place,
} from "./model/reach";
import { withEmptyLayer } from "./model/purposes";
import { readySets, type Ready } from "./model/ready";
import {
  layerName,
  viewBinding,
  viewIntent,
  type ViewContext,
} from "./model/view";
import type {
  BoardKey,
  Change,
  Command,
  Found,
  LayerRoom,
  Listening,
  Preview,
  Room,
  SheetLayer,
} from "./desk";
import { download } from "./download";
import { readAddress } from "./gallery/address";
import { useComputer, useProfiles, useRoom } from "./settings";
import { useConnection } from "./useConnection";
import { useEditor } from "./useEditor";
import { useTest } from "./useTest";

export type Bench =
  | "key"
  | "ready"
  | "changes"
  | "versions"
  | "check"
  | "find"
  | "ask"
  | "keyboard";

interface Placing {
  label: string;
  /** What will happen, in one short sentence. */
  note?: string;
  /** What a key becomes. The key's own intent comes in, so a hold can stay. */
  make: (intent: Intent) => Intent;
  /** Put it on one key and stop. */
  once: boolean;
}

/** An assistant answers "where is it" on the board itself. */
export interface Pointing {
  layerIndex: number;
  keys: ReadonlySet<number>;
  say: string;
}

const NONE: ReadonlySet<number> = new Set();
const FIXTURES = {
  "1": createWaferFixture,
  wafer: createWaferFixture,
  split42: createWaferMockFixture,
  sixty: createSixtyFixture,
} as const;

/** Any of the demo keyboards: a WAFER, or one of the many in ZMK itself. */
function demoFixture(id: string): MockDeviceFixture | undefined {
  if (id in FIXTURES) return FIXTURES[id as keyof typeof FIXTURES]();
  return BOARDS.some((board) => board.id === id)
    ? createBoardFixture(id)
    : undefined;
}

const DEFAULT_LAYOUT = createWaferFixture().physicalLayouts[0];
const layoutSlot = (serial: string) => `wafer.layout.${serial}`;

/**
 * Everything Studio knows and can do, without a single pixel. A view takes this
 * and decides only how it looks.
 */
export function useStudio() {
  const connection = useConnection();
  const editor = useEditor(connection);
  const { keymap, layout, isReady } = editor;
  const [computer, setComputer] = useComputer();
  const [profiles, renameProfile] = useProfiles(connection.device?.serial);
  const [light, setLight] = useRoom();

  const [place, setPlace] = useState<Room>("edit");
  const [layerIndex, setLayerIndex] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<number>>(NONE);
  const [primary, setPrimary] = useState<number>();
  const [target, setTarget] = useState<"tap" | "hold">("tap");
  const [listening, setListening] = useState<Listening>();
  const [bench, setBench] = useState<Bench>("ready");
  const [preview, setPreview] = useState<Preview>();
  const [placing, setPlacing] = useState<Placing>();
  /** Somebody shows where something is, in words and on the board. */
  const [pointing, setPointing] = useState<Pointing>();
  const [readyId, setReadyId] = useState<string>();
  /** A set under the pointer. The board shows it, nothing is chosen yet. */
  const [peekId, setPeekId] = useState<string>();
  const [readyChoice, setReadyChoice] = useState<string>();
  const [versionId, setVersionId] = useState<string>();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [drying, setDrying] =
    useState<ReadonlyMap<number, ReadonlySet<number>>>();
  const [said, setSaid] = useState<string>();
  const [renaming, setRenaming] = useState(false);
  /** Somebody wants one more layer. The id says for what, "" is not yet. */
  const [adding, setAdding] = useState<string>();
  const [room, setRoom] = useState<LayerRoom>("layer");
  const [about, setAbout] = useState(false);
  /** The layouts of other people are open, or the one of somebody. */
  const [gallery, setGallery] = useState<{ by?: string } | undefined>(
    readAddress,
  );
  const [notices, setNotices] = useState(false);
  const [carried, setCarried] = useState<{
    intent: Intent;
    x: number;
    y: number;
  }>();
  const copied = useRef<BehaviorBinding>();
  const findInput = useRef<HTMLInputElement>(null);

  // ---- The board, also when there is no keyboard yet -----------------------

  const serial = connection.device?.serial;
  useEffect(() => {
    if (!isReady || !layout || !serial) return;
    try {
      localStorage.setItem(layoutSlot(serial), JSON.stringify(layout));
    } catch {
      // Only used to show the unlock key next time.
    }
  }, [isReady, layout, serial]);

  const remembered = useMemo<PhysicalLayout | undefined>(() => {
    if (!serial) return undefined;
    try {
      const raw = localStorage.getItem(layoutSlot(serial));
      return raw ? (JSON.parse(raw) as PhysicalLayout) : undefined;
    } catch {
      return undefined;
    }
  }, [serial]);

  const drawn = layout ?? remembered ?? DEFAULT_LAYOUT;
  const shape: BoardShape = useMemo(() => boardShape(drawn), [drawn]);
  const order = useMemo(() => readingOrder(drawn), [drawn]);

  /** What stands in the file and not on the keyboard. */
  const [kept, setKept] = useState(() => readOwn(undefined));
  useEffect(() => setKept(readOwn(serial)), [serial]);
  const own = useMemo(() => {
    // Undo takes a layer away, and what was planned for it waits for nothing.
    const { now } = kept;
    const here = new Set(editor.keymap?.layers.map(({ id }) => id));
    return here.size === 0 ||
      now.later.every(({ layerId }) => here.has(layerId))
      ? now
      : { ...now, later: now.later.filter(({ layerId }) => here.has(layerId)) };
  }, [editor.keymap?.layers, kept]);

  /** What the keyboard tells about itself, if it is one that does. */
  const firmware = useFirmware(connection, isReady && !connection.locked);

  const catalog = useMemo(() => {
    const refs = new Map([
      ...(firmware.tree ? refsIn([firmware.tree.root]) : []),
      ...refsOf(own.head),
    ]);
    return { ...editor.catalog, refs };
  }, [editor.catalog, firmware.tree, own.head]);

  // What is built in the Firmware tab is part of the files, and kept there.
  const built = useSyncExternalStore(onRecipeChange, countRecipeChanges);
  /** Holds that get another timing with the next firmware. */
  const tuned = useMemo(
    () =>
      editor.keymap
        ? tunedKeys(readRecipes(serial), editor.keymap, catalog)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [built, catalog, editor.keymap, serial],
  );

  const patchOwn = useCallback(
    (part: Partial<OwnCode>) =>
      setKept((before) => {
        const after = { ...before, now: { ...before.now, ...part } };
        storeOwn(serial, after);
        return after;
      }),
    [serial],
  );
  const onUsed = useCallback(
    () =>
      setSaid(
        "The keymap of the firmware counts now. What was saved before is under Changes.",
      ),
    [],
  );
  const newFirmware = useNewFirmware({
    editor,
    firmware,
    own,
    onUsed,
    patch: patchOwn,
  });
  const setOwn = useCallback(
    (next: OwnCode) =>
      setKept((before) => {
        const after = { now: next, before: [...before.before, before.now] };
        storeOwn(serial, after);
        return after;
      }),
    [serial],
  );
  const undoOwn = useCallback(
    () =>
      setKept((before) => {
        const last = before.before[before.before.length - 1];
        if (!last) return before;
        const after = { now: last, before: before.before.slice(0, -1) };
        storeOwn(serial, after);
        return after;
      }),
    [serial],
  );

  // ---- What is on screen ----------------------------------------------------

  const layers = useMemo(() => keymap?.layers ?? [], [keymap]);
  const at = Math.min(layerIndex, Math.max(0, layers.length - 1));
  const layer = layers[at];

  const context = useMemo<ViewContext>(
    () => ({ catalog, computer, layers, profiles }),
    [catalog, computer, layers, profiles],
  );
  const reading = useMemo(
    () =>
      keymap
        ? read(keymap, catalog, layout?.keys.length)
        : { intents: [], paths: [], stacks: [] },
    [catalog, keymap, layout?.keys.length],
  );

  const shown = useMemo(() => {
    if (!keymap || !preview) return keymap;
    const all = (preview.newLayers ?? []).reduce(
      (wide, name, index) => withEmptyLayer(wide, NOT_YET + index, name),
      keymap,
    ).layers;
    if (preview.isBefore) return { ...keymap, layers: all };
    return {
      ...keymap,
      layers: all.map((entry) => {
        const changes = preview.changes.get(entry.id);
        return changes
          ? {
              ...entry,
              bindings: entry.bindings.map(
                (binding, position) => changes.get(position) ?? binding,
              ),
            }
          : entry;
      }),
    };
  }, [keymap, preview]);
  const shownReading = useMemo(
    () =>
      shown && shown !== keymap
        ? read(shown, catalog, layout?.keys.length)
        : reading,
    [catalog, keymap, layout?.keys.length, reading, shown],
  );

  const shownContext = useMemo(
    () => (preview?.layers ? { ...context, layers: preview.layers } : context),
    [context, preview?.layers],
  );
  const keysOf = useCallback(
    (index: number): BoardKey[] => {
      const bindings = shown?.layers[index]?.bindings;
      if (!bindings) {
        return shape.keys.map(() => ({
          view: { kind: "press", main: "", char: false, title: "Key" },
        }));
      }
      const planned = preview?.isBefore ? undefined : preview?.own;
      const code = planned ?? own;
      const layerId = shown.layers[index].id;
      const later = new Map(
        code.later
          .filter((entry) => entry.layerId === layerId)
          .map(({ key, text }) => [key, text]),
      );
      return bindings.map((binding, position) => {
        const soon = later.get(position);
        const next = soon && viewLater(soon, code, shownContext);
        // A proposal shows what will be. Without one the board shows what is.
        if (next && planned) return { view: next, later: next.title };
        const view = viewBinding(binding, shownContext);
        if (next) return { view, later: next.title };
        const tuning = tuned.find(
          (entry) => entry.layerId === layerId && entry.key === position,
        );
        if (tuning) return { view, later: sayTuned(tuning.name) };
        if (view.kind !== "through") return { view };
        const under = resolve(shownReading, index, position);
        return {
          view,
          below:
            under.intent.kind === "through"
              ? undefined
              : viewIntent(under.intent, shownContext),
        };
      });
    },
    [
      shape.keys,
      shown,
      tuned,
      shownContext,
      shownReading,
      own,
      preview?.isBefore,
      preview?.own,
    ],
  );

  /** Layers that open when others are on together, which no key says. */
  const togetherOf = useCallback(
    (index: number): number[] | undefined =>
      firmware.tree?.conditions.find(({ opens }) => opens === layers[index]?.id)
        ?.all,
    [firmware.tree, layers],
  );
  const found = useMemo(
    () =>
      firmware.tree && keymap ? findIn(firmware.tree, keymap, context) : [],
    [context, firmware.tree, keymap],
  );

  // Hold a layer on the keyboard and the board turns to it. Let go, and it goes
  // back to where you were.
  const resting = useRef<number>();
  const looking = useRef(layerIndex);
  looking.current = layerIndex;
  const { live } = firmware;
  useEffect(() => {
    if (!live) return;
    const index = layers.findIndex(({ id }) => id === live.top);
    if (index > 0) {
      resting.current ??= looking.current;
      setLayerIndex(index);
    } else if (resting.current !== undefined) {
      setLayerIndex(resting.current);
      resting.current = undefined;
    }
    // Only when something happens on the keyboard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  const reachOf = useCallback(
    (index: number, short = false): string => {
      const path = reading.paths[index];
      if (index === 0) return "Always on";
      const together = path ? undefined : togetherOf(index);
      if (together) {
        const names = together.map((id) => layerName(layers, id));
        return `${names.join(" and ")} together`;
      }
      if (!path) return short ? "no key" : "No key opens this layer";
      const names = path.map((step) => {
        // Named by what it is on the first layer. That is what a finger knows.
        const base = reading.intents[0][step.position];
        const tap = tapOf(base);
        const label = viewIntent(base, context).main;
        const name =
          tap !== undefined
            ? legendForUsage(tap, computer).name
            : base.kind === "layer" && layers[index]?.id === base.layerId
              ? "its own key"
              : label || `key ${step.position + 1}`;
        const verb = {
          hold: "Hold",
          toggle: "Press",
          next: "Tap",
          switch: "Press",
        }[step.mode];
        return `${verb} ${name}`;
      });
      if (short) return names[names.length - 1];
      return names
        .map((name, step) => (step === 0 ? name : lowerFirst(name)))
        .join(", then ");
    },
    [computer, context, layers, reading, togetherOf],
  );

  const findings = useMemo(
    () => (keymap ? check(keymap, reading, catalog, computer) : []),
    [catalog, computer, keymap, reading],
  );

  const changes = useMemo<Change[]>(() => {
    const list: Change[] = [];
    layers.forEach((entry) => {
      const positions = editor.changed.get(entry.id);
      const before = editor.before(entry.id);
      [...(positions ?? [])]
        .sort((left, right) => order.indexOf(left) - order.indexOf(right))
        .forEach((position) =>
          list.push({
            layerId: entry.id,
            position,
            before: before?.[position],
            after: entry.bindings[position],
          }),
        );
    });
    return list;
  }, [editor, layers, order]);

  // ---- Choosing keys ----------------------------------------------------------

  const clearSelection = useCallback(() => {
    setSelected(NONE);
    setPrimary(undefined);
    setListening(undefined);
  }, []);

  const leaveTools = useCallback(() => {
    setPreview(undefined);
    setPlacing(undefined);
    setPointing(undefined);
    setReadyId(undefined);
    setReadyChoice(undefined);
    setPeekId(undefined);
    setVersionId(undefined);
    setAdding(undefined);
  }, []);

  const goTo = useCallback(
    (next: Bench) => {
      if (next !== "key") clearSelection();
      leaveTools();
      setPlace("edit");
      setBench(next);
      if (next !== "find") setQuery("");
    },
    [clearSelection, leaveTools],
  );

  const chooseLayer = useCallback(
    (index: number) => {
      setLayerIndex(index);
      setPointing(undefined);
      setPreview((before) =>
        readyId
          ? undefined
          : before?.proposal
            ? { ...before, openNew: undefined }
            : before,
      );
      setRenaming(false);
      setListening(undefined);
      setSaid(undefined);
    },
    [readyId],
  );

  const pick = useCallback((positions: number[], main: number) => {
    setSelected(new Set(positions));
    setPrimary(main);
    setPreview(undefined);
    setReadyId(undefined);
    setPeekId(undefined);
    setVersionId(undefined);
    setQuery("");
    setBench("key");
  }, []);

  const intentAt = useCallback(
    (position: number): Intent =>
      reading.intents[at]?.[position] ?? { kind: "none" },
    [at, reading],
  );

  const apply = useCallback(
    (
      label: string,
      positions: Iterable<number>,
      make: (intent: Intent, position: number) => Intent,
    ) => {
      if (!layer) return;
      const next = new Map<number, BehaviorBinding>();
      for (const position of positions) {
        const binding = writeIntent(
          make(intentAt(position), position),
          catalog,
        );
        if (binding) next.set(position, binding);
      }
      editor.write(label, new Map([[layer.id, next]]));
    },
    [catalog, editor, intentAt, layer],
  );

  const onPick = useCallback(
    (position: number, how: { shift: boolean; add: boolean }) => {
      if (placing) {
        apply(placing.label, [position], placing.make);
        if (placing.once) {
          setPlacing(undefined);
          pick([position], position);
        }
        return;
      }
      setListening((before) => (before === "all" ? "all" : undefined));
      if (how.shift && primary !== undefined) {
        const from = order.indexOf(primary);
        const to = order.indexOf(position);
        pick(order.slice(Math.min(from, to), Math.max(from, to) + 1), position);
        return;
      }
      if (how.add && selected.size > 0) {
        const next = new Set(selected);
        if (next.has(position) && next.size > 1) next.delete(position);
        else next.add(position);
        pick([...next], next.has(position) ? position : [...next][0]);
        return;
      }
      pick([position], position);
    },
    [apply, order, pick, placing, primary, selected],
  );

  const swap = useCallback(
    (from: number, to: number) => {
      if (!layer) return;
      editor.write(
        "swapping two keys",
        new Map([
          [
            layer.id,
            new Map([
              [from, layer.bindings[to]],
              [to, layer.bindings[from]],
            ]),
          ],
        ]),
      );
      pick([to], to);
    },
    [editor, layer, pick],
  );

  // ---- Changing keys -----------------------------------------------------------

  const setTap = useCallback(
    (usage: number, positions: Iterable<number> = selected) =>
      apply("changing a key", positions, (intent) => withTap(intent, usage)),
    [apply, selected],
  );

  const primaryIntent = primary === undefined ? undefined : intentAt(primary);

  const mirrorTargets = useMemo(() => {
    if (!layout) return [];
    return [...selected].flatMap((position) => {
      const other = mirrorPosition(layout, position);
      return other === undefined ? [] : [[position, other] as const];
    });
  }, [layout, selected]);

  const mirror = useCallback(() => {
    if (!layer) return;
    const next = new Map<number, BehaviorBinding>();
    for (const [position, other] of mirrorTargets) {
      const intent = intentAt(position);
      const target = intentAt(other);
      const hold = holdOf(intent);
      // Letters are never symmetric, holds and modifiers are. So the other half
      // keeps what it types and gets the hold with the hand changed.
      const turned =
        hold?.kind === "modifier"
          ? withHold(target, { ...hold, usage: mirrorUsage(hold.usage) })
          : hold
            ? withHold(target, hold)
            : intent.kind === "press"
              ? { ...intent, usage: mirrorUsage(intent.usage) }
              : intent;
      const binding = writeIntent(turned, catalog);
      if (binding) next.set(other, binding);
    }
    editor.write("mirroring", new Map([[layer.id, next]]));
  }, [catalog, editor, intentAt, layer, mirrorTargets]);

  // ---- Press it ------------------------------------------------------------------

  useEffect(() => {
    if (!listening || place !== "edit" || primary === undefined) return;
    // A modifier counts when it is let go again and nothing came in between.
    // Until then it could still be the start of Ctrl + arrow.
    let pending: string | undefined;

    const take = (usage: number) => {
      if (target === "hold") {
        if (!isModifierUsage(usage)) return;
        apply("changing a hold", selected, (intent) =>
          withHold(intent, { kind: "modifier", usage }),
        );
        setListening(undefined);
        return;
      }
      setTap(usage, listening === "all" ? [primary] : selected);
      if (listening === "one") {
        setListening(undefined);
        return;
      }
      const next = stepPosition(order, primary, 1);
      if (next === undefined) setListening(undefined);
      else {
        setPrimary(next);
        setSelected(new Set([next]));
      }
    };
    const step = (direction: 1 | -1) => {
      const next = stepPosition(order, primary, direction);
      if (next === undefined) return;
      setPrimary(next);
      setSelected(new Set([next]));
    };

    const down = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      // Esc is a key you may want. Only where it cannot be meant it stops.
      if (
        event.key === "Escape" &&
        (listening === "all" || target === "hold")
      ) {
        setListening(undefined);
        return;
      }
      if (isModifierCode(event.code)) {
        pending = event.code;
        return;
      }
      pending = undefined;
      if (event.ctrlKey || event.metaKey || event.altKey) {
        if (listening === "all" && event.code === "ArrowRight") step(1);
        if (listening === "all" && event.code === "ArrowLeft") step(-1);
        return;
      }
      const usage = usageForCode(event.code);
      if (usage !== undefined) take(usage);
    };
    const up = (event: KeyboardEvent) => {
      if (pending !== event.code) return;
      pending = undefined;
      const usage = usageForCode(event.code);
      if (usage !== undefined) take(usage);
    };
    const blur = () => {
      pending = undefined;
    };
    window.addEventListener("keydown", down, { capture: true });
    window.addEventListener("keyup", up, { capture: true });
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down, { capture: true });
      window.removeEventListener("keyup", up, { capture: true });
      window.removeEventListener("blur", blur);
    };
  }, [apply, listening, order, place, primary, selected, setTap, target]);

  // ---- Carrying a key from the picker onto the board -------------------------------

  const onDragKey = useCallback(
    (intent: Intent, event: ReactPointerEvent) => {
      if (event.button !== 0 || event.pointerType === "touch") return;
      const start = { x: event.clientX, y: event.clientY };
      let moving = false;
      const keyAt = (x: number, y: number) => {
        const element = document
          .elementFromPoint(x, y)
          ?.closest<HTMLElement>(".board [data-key]");
        return element ? Number(element.dataset.key) : undefined;
      };
      const move = (next: globalThis.PointerEvent) => {
        if (
          !moving &&
          Math.hypot(next.clientX - start.x, next.clientY - start.y) < 8
        )
          return;
        moving = true;
        setCarried({ intent, x: next.clientX, y: next.clientY });
      };
      const up = (last: globalThis.PointerEvent) => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        setCarried(undefined);
        const position = moving ? keyAt(last.clientX, last.clientY) : undefined;
        if (position === undefined) return;
        apply("changing a key", [position], (before) =>
          intent.kind === "press" ? withTap(before, intent.usage) : intent,
        );
        pick([position], position);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    },
    [apply, pick],
  );

  // ---- Ready-made, versions, check ----------------------------------------------

  const sets = useMemo(
    () =>
      keymap && layout
        ? readySets({
            keymap,
            reading,
            catalog,
            computer,
            profiles,
            layout,
            layerIndex: at,
          })
        : [],
    [at, catalog, computer, keymap, layout, profiles, reading],
  );

  // The chosen set is on the board right away, and so is the one under the
  // pointer. Looking costs nothing, so nobody has to guess what a name means.
  useEffect(() => {
    if (bench !== "ready" || !layer) return;
    const id = peekId ?? readyId;
    const set = sets.find((entry) => entry.id === id);
    if (!set || set.blocked) {
      setPreview(undefined);
      return;
    }
    const choice =
      (id === readyId ? readyChoice : undefined) ?? set.choices[0]?.id ?? "";
    setPreview({
      label: set.title,
      changes: new Map([[layer.id, set.build(choice)]]),
    });
  }, [bench, layer, peekId, readyChoice, readyId, sets]);

  /** Some sets would cover the letters. They go where most keys are free. */
  const chooseSet = useCallback(
    (id: string, choice?: string) => {
      setReadyId(id);
      setReadyChoice(choice);
      setPeekId(undefined);
      if (choice || !keymap || !layout) return;
      if (!sets.find((set) => set.id === id)?.needsLayer) return;
      let best: { index: number; covers: number } | undefined;
      keymap.layers.forEach((_, index) => {
        const set = readySets({
          keymap,
          reading,
          catalog,
          computer,
          profiles,
          layout,
          layerIndex: index,
        }).find((entry) => entry.id === id);
        if (!set || set.blocked) return;
        const covers = [...set.build(set.choices[0]?.id ?? "").keys()].filter(
          (position) =>
            !["through", "none"].includes(
              reading.intents[index]?.[position]?.kind ?? "none",
            ),
        ).length;
        if (!best || covers < best.covers) best = { index, covers };
      });
      if (best) setLayerIndex(best.index);
    },
    [catalog, computer, keymap, layout, profiles, reading, sets],
  );

  const takeSet = (set: Ready, choice: string) => {
    if (!layer) return;
    editor.write(set.title, new Map([[layer.id, set.build(choice)]]));
    leaveTools();
  };

  const fix = (finding: Finding) => {
    const how = finding.fix;
    if (!how) return;
    if (how.kind === "show") {
      chooseLayer(how.layerIndex);
      return;
    }
    if (how.kind === "place") {
      const asHold = isModifierUsage(how.usage);
      setPlacing({
        label: how.label,
        once: true,
        make: (intent) =>
          asHold
            ? withHold(intent, { kind: "modifier", usage: how.usage })
            : withTap(intent, how.usage),
      });
      return;
    }
    setPlacing({
      label: how.label,
      once: true,
      make: () => ({
        kind: "action",
        behaviorId: how.behaviorId,
        param1: 0,
        param2: 0,
      }),
    });
  };

  // ---- The files ----------------------------------------------------------------------

  const [isCodeOpen, setCodeOpen] = useState(false);

  const { device } = connection;
  const names = useMemo(
    () => ({
      conf: own.names?.conf ?? firmware.files.conf?.name,
      keymap: own.names?.keymap ?? firmware.files.keymap?.name,
    }),
    [firmware.files, own.names],
  );
  const filesOf = useCallback(
    (which: Keymap, code: OwnCode): Files =>
      writeFiles({ device, context, layout, names, order }, which, code),
    [context, device, layout, names, order],
  );

  // The file in the firmware has the macros, combos and comments that the
  // keyboard itself never tells. The keys are taken from the keyboard: they may
  // have changed since.
  const { conf: confFile, keymap: keymapFile } = firmware.files;
  useEffect(() => {
    if (!keymapFile || !keymap) return;
    const plain = filesOf(keymap, NOTHING);
    const { built, head } = splitSource(
      keymapFile.text,
      new Set(includesIn(plain.keymap.text)),
    );
    const beside = readBeside(keymapFile.text, keymap, catalog);
    setKept((before) => {
      const after = takenOver(before, keymapFile.crc32, {
        // Built in another browser: here it is code like all the rest.
        head: built && !plain.built ? `${head}\n\n${built}`.trim() : head,
        conf: (confFile?.text ?? "").trim(),
        ...beside,
      });
      if (!after) return before;
      storeOwn(serial, after);
      return after;
    });
    // Once for each firmware, whatever changes on the board later.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confFile, keymapFile, Boolean(keymap), serial]);

  const { markSent } = newFirmware;
  const downloadKeymap = useCallback(() => {
    if (!keymap) return;
    const { conf, guessed, keymap: file } = filesOf(keymap, own);
    download(file.name, file.text);
    if (conf.text) download(conf.name, conf.text);
    markSent();
    setSaid(
      guessed.length > 0
        ? `Saved. Check these names against your config: ${guessed.map((ref) => `&${ref}`).join(", ")}`
        : conf.text
          ? `Saved, with a .conf file. Its lines go into yours.`
          : "Saved. It has all layers, with the changes on the board.",
    );
  }, [filesOf, keymap, markSent, own]);

  const fit = useCallback(
    (source: string, conf: string) => {
      if (!keymap) throw new Error("There is no keyboard yet.");
      const plain = filesOf(keymap, NOTHING);
      return aroundConfig(
        source,
        conf,
        keymap,
        catalog,
        { built: plain.built, text: plain.keymap.text },
        layout?.keys.length,
      );
    },
    [catalog, filesOf, keymap, layout?.keys.length],
  );
  const written = useMemo(
    () => (keymap ? filesOf(keymap, own) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [built, filesOf, keymap, own],
  );
  const compose = useCallback(
    (source: string, conf: string) => {
      if (!keymap || !written) return undefined;
      const around = fit(source, conf);
      // What somebody wrote around the keys in Studio needs the whole file.
      const isAsBefore = around.head === own.head;
      const patched = isAsBefore
        ? patchKeymap({
            catalog,
            keyCount: layout?.keys.length,
            keymap,
            later: written.later,
            room: own.spare,
            source,
            written,
          })
        : undefined;
      return {
        conf:
          own.conf.trim() === around.conf
            ? patchConf(conf, written.conf.text.split("\n"))
            : written.conf.text,
        isRewritten: patched === undefined,
        keymap: patched ?? written.keymap.text,
      };
    },
    [
      catalog,
      fit,
      keymap,
      layout?.keys.length,
      own.conf,
      own.head,
      own.spare,
      written,
    ],
  );
  const github = useGitHub({
    compose,
    fit,
    name: device?.name,
    onSaved: markSent,
    own,
    patch: patchOwn,
    serial: keymap && serial,
  });

  const openKeymap = useCallback(
    async (file: File) => {
      if (!keymap) return;
      try {
        const source = await file.text();
        const result = readKeymapFile(
          source,
          keymap,
          catalog,
          layout?.keys.length,
        );
        const next = new Map<number, Map<number, BehaviorBinding>>();
        result.layers.forEach((entry, index) => {
          const there = keymap.layers[index];
          if (!there) return;
          const keys = new Map<number, BehaviorBinding>();
          entry.bindings.forEach((binding, position) => {
            if (binding && there.bindings[position])
              keys.set(position, binding);
          });
          next.set(there.id, keys);
        });
        editor.write(`opening ${file.name}`, next);
        // Macros, combos and defines stay with it, for the next build.
        const { head } = splitSource(
          source,
          new Set(includesIn(filesOf(keymap, NOTHING).keymap.text)),
        );
        const later = result.layers
          .flatMap(
            ({ bindings, texts }, index) =>
              bindings.flatMap((binding, key) =>
                binding || !keymap.layers[index]
                  ? []
                  : [
                      {
                        layerId: keymap.layers[index].id,
                        key,
                        text: texts[key],
                      },
                    ],
              ),
            // A timing made here is still here, and says for itself where it goes.
          )
          .filter(
            (entry) =>
              !tuned.some(
                (other) => isSpot(entry, other) && entry.text === other.text,
              ),
          );
        const inside = result.layers.flatMap(({ inside: text }, index) =>
          text && keymap.layers[index]
            ? [{ layerId: keymap.layers[index].id, text }]
            : [],
        );
        if (head || later.length > 0 || inside.length > 0) {
          setOwn({ ...own, head, later, inside });
        }
        const left = [
          result.layers.length > keymap.layers.length
            ? `${result.layers.length - keymap.layers.length} layers had no room`
            : undefined,
          result.skipped.length > 0
            ? `not known here: ${result.skipped.slice(0, 4).join(", ")}${result.skipped.length > 4 ? " …" : ""}`
            : undefined,
        ].filter(Boolean);
        leaveTools();
        setBench("changes");
        setSaid(
          `${file.name} is on the board, not saved yet.${left.length > 0 ? ` Left out: ${left.join("; ")}.` : ""}`,
        );
      } catch (cause) {
        setSaid(
          cause instanceof Error ? cause.message : "This file can't be read.",
        );
      }
    },
    [
      catalog,
      editor,
      filesOf,
      keymap,
      layout?.keys.length,
      leaveTools,
      own,
      setOwn,
      tuned,
    ],
  );

  // ---- Saving -------------------------------------------------------------------------

  const save = useCallback(async () => {
    const wet = editor.changed;
    leaveTools();
    setListening(undefined);
    if (await editor.save()) {
      setDrying(wet);
      setSaid(undefined);
      window.setTimeout(() => setDrying(undefined), 900);
    }
  }, [editor, leaveTools]);

  // The newest message counts. An old refusal must not hide what came after it.
  const { clearProblem } = editor;
  useEffect(() => {
    if (said) clearProblem();
  }, [clearProblem, said]);
  useEffect(() => {
    if (!said) return;
    const timer = window.setTimeout(() => setSaid(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [said]);

  useEffect(() => {
    setLayerIndex(0);
    clearSelection();
    leaveTools();
    setBench("ready");
    setPlace("edit");
  }, [clearSelection, connection.conn, leaveTools]);

  // ---- Test ----------------------------------------------------------------------------

  const leaveTest = useCallback(() => setPlace("edit"), []);
  const test = useTest({
    isOn: place === "test" && isReady,
    reading,
    computer,
    order,
    onLeave: leaveTest,
  });

  const changedChars = useMemo(() => {
    const chars = new Set<string>();
    for (const { after } of changes) {
      const intent = viewUsage(after, catalog);
      if (intent === undefined) continue;
      charsForUsage(intent, computer)
        .filter(({ with: extra }) => !extra)
        .forEach(({ char }) => chars.add(char));
    }
    return [...chars];
  }, [catalog, changes, computer]);

  // ---- Find -------------------------------------------------------------------------------

  const commands = useMemo<Command[]>(() => {
    if (!isReady) return [];
    const mod = computer.system === "mac" ? "⌘" : "Ctrl ";
    const all = layers[at] ? layerName(layers, layers[at].id) : "";
    return [
      {
        id: "save",
        label: "Save to the keyboard",
        words: "store flash permanent",
        keys: `${mod}S`,
        disabled: editor.changedCount === 0 && !editor.onTrial,
        run: () => void save(),
      },
      {
        id: "undo",
        label: editor.history.undoLabel
          ? `Undo ${editor.history.undoLabel}`
          : "Undo",
        keys: `${mod}Z`,
        disabled: !editor.history.undoLabel,
        run: editor.undo,
      },
      {
        id: "type",
        label: `Type all of ${all}`,
        words: "press listen fast bind",
        run: () => {
          pick([order[0]], order[0]);
          setTarget("tap");
          setListening("all");
        },
      },
      {
        id: "test",
        label: "Test the keys",
        words: "try switch broken practise learn",
        run: () => setPlace("test"),
      },
      {
        id: "sheet",
        label: "Print all layers",
        words: "overview cheat sheet picture png pdf svg export",
        run: () => setPlace("print"),
      },
      {
        id: "code",
        label: isCodeOpen ? "Hide the code" : "Show the code",
        words: "code keymap file conf devicetree source macro",
        run: () => setCodeOpen(!isCodeOpen),
      },
      {
        id: "file",
        label: "Save the .keymap file",
        words: "export download zmk config backup",
        run: downloadKeymap,
      },
      {
        id: "add",
        label: "Add a layer",
        words: "new",
        run: () => {
          goTo("ready");
          setAdding("");
        },
      },
      {
        id: "layouts",
        label: "Layouts by other people",
        words: "gallery examples keymaps community inspiration ideas",
        run: () => setGallery({}),
      },
      {
        id: "duplicate",
        label: `Duplicate ${all}`,
        words: "copy layer",
        disabled: keymap?.availableLayers === 0,
        run: () =>
          void editor
            .addLayer(at)
            .then((index) => index !== undefined && setLayerIndex(index)),
      },
      {
        id: "remove",
        label: `Remove ${all}`,
        words: "delete layer",
        disabled: layers.length < 2,
        run: () => void editor.removeLayer(at),
      },
      ...sets
        .filter(({ blocked }) => !blocked)
        .map((set) => ({
          id: `set:${set.id}`,
          label: set.title,
          words: `${set.why} ready-made`,
          run: () => {
            goTo("ready");
            chooseSet(set.id);
          },
        })),
      {
        id: "versions",
        label: "Go back to an earlier version",
        words: "history restore backup",
        run: () => goTo("changes"),
      },
      {
        id: "computer",
        label: "Change language and system",
        words:
          "settings german deutsch layout legends umlaut mac windows linux bright dark theme",
        run: () => goTo("keyboard"),
      },
      {
        id: "off",
        label: "Disconnect",
        words: "close leave",
        run: connection.disconnect,
      },
      {
        id: "about",
        label: "About Wafer Studio",
        words: "version licence",
        run: () => setAbout(true),
      },
      {
        id: "notices",
        label: "Open-source notices",
        words: "licence license apache zmk",
        run: () => setNotices(true),
      },
    ];
  }, [
    at,
    chooseSet,
    computer.system,
    connection.disconnect,
    downloadKeymap,
    isCodeOpen,
    editor,
    goTo,
    isReady,
    keymap?.availableLayers,
    layers,
    order,
    pick,
    save,
    sets,
  ]);

  const placeSentence = useCallback(
    (entry: Place): string => {
      const on = `on ${layerName(layers, layers[entry.layerIndex].id)}`;
      const extra =
        entry.with === "shift"
          ? "Shift"
          : entry.with === "altgr"
            ? computer.system === "mac"
              ? "Option"
              : "AltGr"
            : undefined;
      if (entry.layerIndex === 0) {
        return extra
          ? `With ${extra}, ${on}`
          : `On ${layerName(layers, layers[0].id)}`;
      }
      const path = reachOf(entry.layerIndex);
      return `${path}${extra ? ` and ${extra}` : ""}, ${on}`;
    },
    [computer.system, layers, reachOf],
  );

  const results = useMemo<Found[]>(() => {
    const text = query.trim();
    if (!text || !isReady) return [];
    const places = findOnKeyboard(text, reading, context);
    const words = text.toLocaleLowerCase().split(/\s+/);
    const matching =
      [...text].length === 1
        ? []
        : commands.filter(({ label, words: more }) =>
            words.every((word) =>
              `${label} ${more ?? ""}`.toLocaleLowerCase().includes(word),
            ),
          );
    const missing =
      places.length === 0 &&
      [...text].length === 1 &&
      usageForChar(text, computer) !== undefined;
    return [
      ...places.map(
        (entry): Found => ({
          kind: "place",
          place: entry,
          how: placeSentence(entry),
        }),
      ),
      ...(missing ? [{ kind: "put", char: text } as const] : []),
      ...matching
        .slice(0, 7)
        .map((command): Found => ({ kind: "command", command })),
    ];
  }, [commands, computer, context, isReady, placeSentence, query, reading]);

  const hit =
    bench === "find"
      ? results[Math.min(active, results.length - 1)]
      : undefined;
  const foundPlace = hit?.kind === "place" ? hit.place : undefined;
  const searching = bench === "find" && Boolean(foundPlace);

  const runFound = (found: Found) => {
    if (found.kind === "place") {
      setLayerIndex(found.place.layerIndex);
      pick([found.place.position], found.place.position);
      findInput.current?.blur();
      return;
    }
    if (found.kind === "put") {
      const usage = usageForChar(found.char, computer);
      if (usage === undefined) return;
      setQuery("");
      setBench("ready");
      setPlacing({
        label: found.char,
        once: true,
        make: (intent) => withTap(intent, usage),
      });
      return;
    }
    if (found.command.disabled) return;
    setQuery("");
    findInput.current?.blur();
    setBench("ready");
    found.command.run();
  };

  // ---- Keys for Studio itself ----------------------------------------------------------------

  useEffect(() => {
    if (!isReady || listening || place === "test") return;
    if (about || gallery || notices) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const element = event.target as HTMLElement | null;
      const typing = element?.closest("input, textarea, select");
      const command = event.metaKey || event.ctrlKey;
      const key = event.key.toLocaleLowerCase();
      const act = (job: () => void) => {
        event.preventDefault();
        job();
      };

      if (command && key === "s") return act(() => void save());
      if (command && key === "k") return act(() => findInput.current?.focus());
      if (command && key === "z" && !typing) {
        return act(event.shiftKey ? editor.redo : editor.undo);
      }
      if (command && key === "y" && !typing) return act(editor.redo);
      if (typing) return;
      if (key === "/" && !command) return act(() => findInput.current?.focus());
      if (place !== "edit") return;

      if (event.key === "Escape") {
        return act(() => {
          if (placing) setPlacing(undefined);
          else if (preview) leaveTools();
          else goTo("ready");
        });
      }
      if (event.altKey && (key === "arrowup" || key === "arrowdown")) {
        return act(() =>
          chooseLayer(
            Math.max(
              0,
              Math.min(layers.length - 1, at + (key === "arrowup" ? -1 : 1)),
            ),
          ),
        );
      }

      const onBoard =
        element === document.body || Boolean(element?.closest(".board"));
      if (!onBoard) return;
      const step = {
        arrowleft: [-1, 0],
        arrowright: [1, 0],
        arrowup: [0, -1],
        arrowdown: [0, 1],
      }[key];
      if (step && !command) {
        return act(() => {
          // From the key that is chosen, or the one that has the focus.
          const focused = element?.closest<HTMLElement>("[data-key]");
          const from =
            primary ?? (focused ? Number(focused.dataset.key) : undefined);
          const next =
            from === undefined
              ? order[0]
              : neighbour(shape, from, step[0], step[1]);
          if (next === undefined) return;
          if (event.shiftKey) pick([...selected, next], next);
          else pick([next], next);
          document
            .querySelector<HTMLElement>(`.board [data-key="${next}"]`)
            ?.focus();
        });
      }
      if (primary === undefined || !layer) return;
      if (event.key === "Enter") return act(() => setListening("one"));
      if (event.key === "Backspace" || event.key === "Delete") {
        return act(() =>
          apply("clearing a key", selected, () =>
            at === 0 ? { kind: "none" } : { kind: "through" },
          ),
        );
      }
      if (command && key === "c") {
        return act(() => {
          copied.current = layer.bindings[primary];
          setSaid(`Copied ${viewBinding(copied.current, context).title}.`);
        });
      }
      if (command && key === "v" && copied.current) {
        const binding = copied.current;
        return act(() =>
          editor.write(
            "pasting",
            new Map([
              [
                layer.id,
                new Map([...selected].map((position) => [position, binding])),
              ],
            ]),
          ),
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    about,
    apply,
    at,
    chooseLayer,
    context,
    editor,
    gallery,
    goTo,
    isReady,
    layer,
    layers.length,
    leaveTools,
    listening,
    notices,
    order,
    pick,
    place,
    placing,
    preview,
    primary,
    save,
    selected,
    shape,
  ]);

  // ---- Demo ---------------------------------------------------------------------------------------

  const { connect } = connection;
  const [boardId, setBoardId] = useState<string>();
  const openDemo = useCallback(
    (id: string = "1") => {
      const fixture = demoFixture(id);
      if (!fixture) return;
      setBoardId(id);
      connect(createMockRpcTransport({ fixture }), true);
    },
    [connect],
  );
  /** A demo keyboard that somebody else has set up. */
  const openLayoutOf = useCallback(
    (opened: Opened) => {
      setBoardId(opened.layout.board);
      connect(createMockRpcTransport({ fixture: fixtureOf(opened) }), true);
    },
    [connect],
  );
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const wanted =
      new URLSearchParams(window.location.search).get("demo") ??
      document.documentElement.dataset.demo;
    if (wanted) openDemo(wanted);
  }, [openDemo]);

  // ---- The unlock key, if this keyboard has been here before -----------------------------------------

  const unlockAt = useMemo(() => {
    if (!connection.locked || !remembered) return undefined;
    const last = editor.versions[0];
    if (!last) return undefined;
    for (const [index, stored] of last.layers.entries()) {
      const position = stored.keys.findIndex(
        ([name]) => name.toLocaleLowerCase() === "studio unlock",
      );
      if (position < 0) continue;
      const via = new Set<number>();
      if (index > 0) {
        last.layers[0].keys.forEach(([name, first], key) => {
          if (/layer/i.test(name) && first === index) via.add(key);
        });
      }
      return { position, via };
    }
    return undefined;
  }, [connection.locked, editor.versions, remembered]);

  // ---- Screen -------------------------------------------------------------------------------------------

  const isOffline = !connection.conn;
  const testing = place === "test" && isReady;
  const boardLayer = testing
    ? test.state.layerIndex
    : foundPlace?.layerIndex ??
      pointing?.layerIndex ??
      (preview?.openNew === undefined ? at : layers.length + preview.openNew);
  const boardLayerId = shown?.layers[boardLayer]?.id;
  const boardChanged =
    boardLayerId === undefined
      ? NONE
      : preview
        ? new Set([
            ...(preview.changes.get(boardLayerId)?.keys() ?? []),
            ...newLater(preview.own, own, boardLayerId),
          ])
        : editor.changed.get(boardLayerId) ?? NONE;
  const path = (index: number) =>
    new Set((reading.paths[index] ?? []).map(({ position }) => position));

  /** With a layer that is new, the keys that would open it. */
  const opens = (index: number) =>
    new Set([
      ...(index < layers.length || preview?.isBefore
        ? []
        : shownReading.paths[index] ?? []
      ).map(({ position }) => position),
      ...(preview?.look === undefined ? [] : [preview.look]),
    ]);

  const boardKeys = keysOf(boardLayer);
  const boardProps = testing
    ? {
        live: test.state.live,
        heard: test.state.heard,
        lit: test.state.lit,
        via: test.state.via,
      }
    : searching && foundPlace
      ? {
          lit: new Set([foundPlace.position]),
          via: withShift(
            path(foundPlace.layerIndex),
            foundPlace,
            reading,
            order,
          ),
          searching: true,
        }
      : pointing
        ? {
            lit: pointing.keys,
            via: path(pointing.layerIndex),
            searching: true,
          }
        : unlockAt
          ? {
              lit: new Set([unlockAt.position]),
              via: unlockAt.via,
              searching: true,
            }
          : {
              selected: listening
                ? withoutPrimary(selected, primary)
                : selected,
              live:
                listening && primary !== undefined ? new Set([primary]) : NONE,
              changed: boardChanged,
              via: preview?.proposal
                ? opens(boardLayer)
                : preview?.via === undefined
                  ? undefined
                  : new Set(preview.via),
              drying:
                boardLayerId === undefined
                  ? undefined
                  : drying?.get(boardLayerId),
            };

  const sheetLayers = useMemo<SheetLayer[]>(
    () =>
      place === "print"
        ? layers.map((entry, index) => ({
            name: layerName(layers, entry.id),
            reach: index === 0 ? "" : reachOf(index),
            keys: keysOf(index),
          }))
        : [],
    [keysOf, layers, place, reachOf],
  );

  const removeLayer = () => {
    if (!layer) return;
    const name = layerName(layers, layer.id);
    void editor
      .removeLayer(at)
      .then(() => setSaid(`${name} is gone. Undo brings it back.`));
  };

  const tryOut = () =>
    void editor
      .tryOut()
      .then(
        (ok) =>
          ok &&
          setSaid(
            "The keyboard uses it now. Save it, or it is gone when you unplug.",
          ),
      );

  const isPrinting = place === "print" && isReady;

  return {
    adding,
    setAdding,
    about,
    boardId: connection.device?.isDemo ? boardId : undefined,
    active,
    apply,
    at,
    bench,
    boardKeys,
    boardLayer,
    boardProps,
    carried,
    catalog,
    changedChars,
    changes,
    chooseLayer,
    chooseSet,
    clearSelection,
    computer,
    connect,
    connection,
    context,
    downloadKeymap,
    editor,
    findInput,
    findings,
    gallery,
    github,
    firmware,
    fix,
    found,
    goTo,
    hit,
    intentAt,
    keysOf,
    isOffline,
    isPrinting,
    isReady,
    keymap,
    layer,
    layerIndex,
    layers,
    leaveTools,
    light,
    listening,
    mirror,
    mirrorTargets,
    notices,
    onDragKey,
    onPick,
    openDemo,
    openKeymap,
    openLayoutOf,
    order,
    pick,
    place,
    placing,
    pointing,
    preview,
    primary,
    primaryIntent,
    profiles,
    query,
    reachOf,
    reading,
    readyChoice,
    readyId,
    removeLayer,
    renameProfile,
    renaming,
    results,
    runFound,
    said,
    save,
    searching,
    selected,
    setAbout,
    setGallery,
    setActive,
    setBench,
    setComputer,
    setLayerIndex,
    setLight,
    setListening,
    setNotices,
    setPeekId,
    setPlace,
    setPlacing,
    setPointing,
    setPreview,
    own,
    setOwn,
    tuned,
    newFirmware,
    /** Lines that are not in the firmware yet. Unknown when it does not tell. */
    hasOwnCode:
      kept.from !== undefined &&
      (own.head !== kept.from.head || own.conf !== kept.from.conf),
    room,
    setRoom,
    undoOwn,
    canUndoOwn: kept.before.length > 0,
    filesOf,
    isCodeOpen,
    setCodeOpen,
    /** The keymap as the board shows it, with what is only proposed. */
    shownKeymap: shown,
    setQuery,
    setReadyChoice,
    setRenaming,
    setSaid,
    setTap,
    setTarget,
    setVersionId,
    sets,
    shape,
    sheetLayers,
    shown,
    swap,
    takeSet,
    target,
    test,
    testing,
    togetherOf,
    tryOut,
    unlockAt,
    versionId,
  };
}

export type StudioModel = ReturnType<typeof useStudio>;

/** "Press Tab" inside a sentence. The key keeps its capital. */
const lowerFirst = (text: string) =>
  text.charAt(0).toLocaleLowerCase() + text.slice(1);

function viewUsage(
  binding: BehaviorBinding,
  catalog: ViewContext["catalog"],
): number | undefined {
  if (binding.behaviorId === catalog.press) return binding.param1;
  if (
    catalog.modTaps.includes(binding.behaviorId) ||
    catalog.layerTaps.includes(binding.behaviorId)
  ) {
    return binding.param2;
  }
  return undefined;
}

function withoutPrimary(
  selected: ReadonlySet<number>,
  primary: number | undefined,
): ReadonlySet<number> {
  return new Set([...selected].filter((position) => position !== primary));
}

/** Finding "A" with Shift also has to show where Shift is. */
function withShift(
  via: Set<number>,
  found: Place,
  reading: ReturnType<typeof read>,
  order: number[],
): Set<number> {
  if (!found.with) return via;
  const wanted =
    found.with === "shift" ? [kb(0xe1), kb(0xe5)] : [kb(0xe6), kb(0xe2)];
  for (const position of order) {
    const intent = reading.intents[0]?.[position];
    if (!intent) continue;
    const hold = holdOf(intent);
    const own = tapOf(intent);
    if (
      (hold?.kind === "modifier" && wanted.includes(hold.usage)) ||
      (own !== undefined && wanted.includes(own))
    ) {
      via.add(position);
      break;
    }
  }
  return via;
}

/** The keys of a layer that a proposal gives something for later. */
export const newLater = (
  next: OwnCode | undefined,
  now: OwnCode,
  layerId: number,
): number[] =>
  (next?.later ?? [])
    .filter(
      ({ layerId: id, key, text }) =>
        id === layerId &&
        !now.later.some(
          (entry) =>
            entry.layerId === id && entry.key === key && entry.text === text,
        ),
    )
    .map(({ key }) => key);
