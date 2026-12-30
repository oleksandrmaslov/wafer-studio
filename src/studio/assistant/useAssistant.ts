// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type {
  BehaviorBinding,
  Keymap,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { viewBinding } from "../model/view";
import { newLater, type StudioModel } from "../useStudio";
import type { LayerChanges } from "../desk";
import type { BoardPicture, RunTool, ToolResult } from "./contract";
import { describeKeyboard, drawPicture } from "./describe";
import { diffLines, shorten } from "../code/diff";
import { viewLater } from "../code/later";
import type { OwnCode } from "../code/own";
import {
  applyEdits,
  applyKeys,
  filled,
  readCode,
  type Edit,
} from "../code/read";
import { bindingEquals } from "../../keyboard/keymapDraft";
import type { NextStep } from "./problem";
import {
  changesOf,
  isNotYet,
  keyCount,
  NOT_YET,
  partsOf,
  readProposal,
  standingOf,
  withNewLayers,
  type Proposal,
  type ProposedKey,
} from "./proposal";
import {
  findPageClaude,
  providerFor,
  ProviderError,
  type Choice,
  type Message,
  type Provider,
} from "./providers";
import { addRecipe, type RecipeInput } from "./recipes";
import contract from "./tools.json";

export interface Said extends Message {
  id: string;
  /** What came with it. */
  proposal?: Proposal;
  /** The name of what was put into Build. */
  built?: string;
  isProblem?: boolean;
  /** What can be done about it. */
  next?: NextStep;
}

const DOING: Readonly<Record<string, string>> = {
  read_keyboard: "Reading your keyboard",
  propose_keys: "Changing keys",
  read_code: "Reading the code",
  write_code: "Writing code",
  build_recipe: "Building it",
  show_keys: "Looking for it",
};

/** The same keys, with the numbers that the new layers really got. */
function withLayerIds(
  changes: LayerChanges,
  ids: readonly number[],
): Map<number, Map<number, BehaviorBinding>> {
  const real = (value: number) => ids[value - NOT_YET] ?? value;
  return new Map(
    [...changes].map(([layerId, keys]) => [
      real(layerId),
      new Map(
        [...keys].map(([key, binding]) => [
          key,
          {
            ...binding,
            param1: real(binding.param1),
            param2: real(binding.param2),
          },
        ]),
      ),
    ]),
  );
}

const withRealLayers = (
  own: OwnCode,
  first: number,
  keymap: Keymap | undefined,
): OwnCode => {
  const real = <T extends { layerId: number }>(entry: T): T =>
    isNotYet(entry.layerId)
      ? {
          ...entry,
          layerId:
            keymap?.layers[first + entry.layerId - NOT_YET]?.id ??
            entry.layerId,
        }
      : entry;
  return { ...own, later: own.later.map(real), inside: own.inside.map(real) };
};

/** The keymap as it would be, for the file. */
export function keymapWith(
  studio: StudioModel,
  which: Proposal,
): Keymap | undefined {
  if (!studio.keymap) return undefined;
  const { changes } = readProposal(studio, which.keys, which.newLayers);
  const next = filled(withNewLayers(studio.keymap, which.newLayers), studio);
  return {
    ...next,
    layers: next.layers.map((layer, index) => ({
      ...layer,
      name:
        which.code?.renames.find((entry) => entry.layer === index)?.name ??
        layer.name,
      bindings: layer.bindings.map((binding, key) => {
        const to = changes.get(layer.id)?.get(key);
        return to && !bindingEquals(to, binding) ? to : binding;
      }),
    })),
  };
}

const MOST_ROWS = 240;

/** The lines of the file that a proposal changes. */
function codeOf(studio: StudioModel, which: Proposal): BoardPicture["code"] {
  const keymap = which.state === "waiting" && keymapWith(studio, which);
  if (!keymap || !studio.keymap) return undefined;
  const before = studio.filesOf(studio.keymap, studio.own);
  const after = studio.filesOf(keymap, which.code?.own ?? studio.own);
  const [name, rows] = [
    ["keymap", diffLines(before.keymap.text, after.keymap.text)] as const,
    ["conf", diffLines(before.conf.text, after.conf.text)] as const,
  ].find(([, all]) => all.some(({ kind }) => kind !== "same")) ?? [
    "keymap",
    [],
  ];
  if (rows.length === 0) return undefined;
  return {
    file: after[name].name,
    rows: shorten(rows)
      .slice(0, MOST_ROWS)
      .map(({ kind, line, text }) => ({
        kind,
        line: line === undefined ? undefined : line + 1,
        text,
      })),
    added: rows.filter(({ kind }) => kind === "add").length,
    removed: rows.filter(({ kind }) => kind === "del").length,
  };
}

const SLOT = "wafer.assistant";
const newId = () => Math.random().toString(36).slice(2, 10);

function readChoice(): Choice | undefined {
  // Where it is not allowed, already asking for it is an error.
  for (const store of [() => sessionStorage, () => localStorage]) {
    try {
      const raw = store().getItem(SLOT);
      if (raw) return JSON.parse(raw) as Choice;
    } catch {
      // Private windows have no storage. The key is asked for again.
    }
  }
  return undefined;
}

function storeChoice(choice: Choice | undefined) {
  try {
    sessionStorage.removeItem(SLOT);
    localStorage.removeItem(SLOT);
    if (choice) {
      (choice.isKept ? localStorage : sessionStorage).setItem(
        SLOT,
        JSON.stringify(choice),
      );
    }
  } catch {
    // Then it lasts as long as the page.
  }
}

/**
 * The assistant, wherever it runs. It reads the keyboard, points at keys and
 * proposes. Taking a proposal is one entry in the undo list like any other
 * change, and saving stays where it always is.
 */
export function useAssistant(studio: StudioModel) {
  // Tools are called long after the picture they were made for.
  const now = useRef(studio);
  now.current = studio;

  const [proposal, setProposalState] = useState<Proposal>();
  const proposalRef = useRef<Proposal>();
  const [talk, setTalk] = useState<Said[]>([]);
  /** One at a time is open. The list of what was said keeps all of them. */
  const setProposal = useCallback((next: Proposal | undefined) => {
    const last = proposalRef.current;
    const old =
      last?.state === "waiting" && last.id !== next?.id
        ? { ...last, state: "replaced" as const }
        : undefined;
    proposalRef.current = next;
    setProposalState(next);
    setTalk((before) =>
      before.map((entry) => {
        const now = [old, next].find(
          (other) => other && other.id === entry.proposal?.id,
        );
        return now ? { ...entry, proposal: now } : entry;
      }),
    );
  }, []);
  const [isBusy, setIsBusy] = useState(false);
  const [doing, setDoing] = useState("");
  /** The answer as far as it is there. */
  const [saying, setSaying] = useState("");
  /** Counts up when something new is in the Firmware tab. */
  const [builtCount, setBuiltCount] = useState(0);
  const stopper = useRef<AbortController>();
  const latest = useRef<{ proposal?: Proposal; built?: string }>({});

  const [page, setPage] = useState<Provider>();
  const [choice, setChoiceState] = useState<Choice | undefined>(readChoice);
  useEffect(() => {
    let isHere = true;
    void findPageClaude().then((found) => isHere && setPage(found));
    return () => {
      isHere = false;
    };
  }, []);
  const setChoice = useCallback((next: Choice | undefined) => {
    storeChoice(next);
    setChoiceState(next);
  }, []);
  const provider = useMemo<Provider | undefined>(
    () => choice && providerFor(choice, page),
    [choice, page],
  );

  // ---- A proposal on the board --------------------------------------------------------

  const show = useCallback((which: Proposal | undefined, index?: number) => {
    const { keymap, setPreview, setLayerIndex } = now.current;
    if (!which || which.state !== "waiting" || !keymap) {
      setPreview(undefined);
      return;
    }
    const parts = partsOf(now.current, which);
    // Where most of it happens. It is the first thing people want to see.
    const most = Math.max(...parts.map((part) => keyCount([part])));
    const open =
      index ?? parts.find((part) => keyCount([part]) === most)?.index;
    const isNew = open !== undefined && open >= keymap.layers.length;
    setPreview({
      label: which.title,
      // Only what is different is lit. The rest of it is there already.
      changes: changesOf(parts),
      newLayers: which.newLayers,
      openNew: isNew ? open - keymap.layers.length : undefined,
      layers: withNewLayers(keymap, which.newLayers).layers,
      own: which.code?.own,
      proposal: which.id,
    });
    if (open !== undefined && !isNew) setLayerIndex(open);
  }, []);

  /** How it was, for as long as somebody wants to compare. */
  const compare = useCallback((isBefore: boolean) => {
    now.current.setPreview((before) =>
      before?.proposal ? { ...before, isBefore } : before,
    );
  }, []);

  /** Points at a key of it, on the layer where it is. */
  const lookAt = useCallback(
    (which: Proposal, index: number, key: number | undefined) => {
      const { layers, setLayerIndex, setPointing, setPreview } = now.current;
      if (which.state === "waiting") {
        const isNew = index >= layers.length;
        setPreview((before) =>
          before?.proposal === which.id
            ? {
                ...before,
                look: key,
                openNew: isNew ? index - layers.length : undefined,
              }
            : before,
        );
        if (!isNew) setLayerIndex(index);
        return;
      }
      // It is on the keyboard by now, and the layers may have moved.
      const id = which.parts.find((part) => part.index === index)?.layerId;
      const made = which.taken?.made[(id ?? 0) - NOT_YET];
      const at = layers.findIndex((layer) => layer.id === (made ?? id));
      if (at < 0) return;
      setPointing(
        key === undefined
          ? undefined
          : { layerIndex: at, keys: new Set([key]), say: "" },
      );
      setLayerIndex(at);
    },
    [],
  );

  const settle = useCallback(
    (state: "taken" | "left", taken?: Proposal["taken"]) => {
      const current = proposalRef.current;
      if (!current) return;
      setProposal({ ...current, state, taken });
      now.current.setPreview(undefined);
    },
    [setProposal],
  );

  const leave = useCallback(() => settle("left"), [settle]);

  const take = useCallback(async (): Promise<string | undefined> => {
    const current = proposalRef.current;
    if (!current || current.state !== "waiting") return undefined;
    const { problems } = readProposal(
      now.current,
      current.keys,
      current.newLayers,
    );
    if (problems.length > 0) return problems.join(" ");
    const parts = partsOf(now.current, current);
    const changes = changesOf(
      parts.filter(({ keys: real }) => real.length > 0),
    );
    const { layers, preview, setLayerIndex } = now.current;
    const { history } = now.current.editor;
    const steps = history.count();
    /** What is on the screen follows a moment later. */
    const settled = () =>
      new Promise((resolve) => window.setTimeout(resolve, 60));

    const keys = new Map<number, ReadonlyMap<number, BehaviorBinding>>();
    let made: readonly number[] = [];
    if (current.newLayers.length > 0) {
      // Layers and keys together, so one undo takes all of it back.
      const first = await now.current.editor.addReadyLayers(
        current.title,
        current.newLayers,
        (ids) => {
          const real = withLayerIds(changes, ids);
          made = [...ids];
          keys.clear();
          real.forEach((entry, layerId) => keys.set(layerId, entry));
          return real;
        },
      );
      if (first === undefined) {
        return "The keyboard has no room for this layer.";
      }
      now.current.setPreview(undefined);
      if (preview?.openNew !== undefined || preview?.proposal !== current.id) {
        setLayerIndex(layers.length + (preview?.openNew ?? 0));
      }
      await settled();
    } else if (changes.size > 0) {
      changes.forEach((entry, layerId) => keys.set(layerId, entry));
      now.current.setPreview(undefined);
      now.current.editor.write(current.title, changes);
    }
    for (const { layer, name } of [
      ...(current.renames ?? []),
      ...(current.code?.renames ?? []),
    ]) {
      await now.current.editor.renameLayer(layer, name);
      await settled();
    }
    let own: OwnCode | undefined;
    if (current.code) {
      const { keymap, setOwn } = now.current;
      const first = (keymap?.layers.length ?? 0) - current.newLayers.length;
      own = withRealLayers(current.code.own, first, keymap);
      setOwn(own);
    }
    const count = history.count();
    settle("taken", { keys, made, own, steps: count - steps, count });
    return undefined;
  }, [settle]);

  /**
   * Something that is decided already, from anywhere but a chat. It is one step like
   * everything else that is taken, with the same way back.
   */
  const accept = useCallback(
    (what: Pick<Proposal, "title" | "keys" | "newLayers" | "renames">) => {
      const parts = partsOf(now.current, what);
      setProposal({ ...what, id: newId(), parts, state: "waiting" });
      now.current.goTo("ready");
      return take();
    },
    [setProposal, take],
  );

  /** Whether the last thing that happened to the keyboard was this one. */
  const canTakeBack = ({ taken }: Proposal) =>
    taken !== undefined &&
    now.current.editor.history.count() === taken.count &&
    (taken.own ? now.current.own === taken.own : taken.steps > 0);

  const takeBack = useCallback(
    (which: Proposal) => {
      if (!which.taken) return;
      for (let step = 0; step < which.taken.steps; step++) {
        now.current.editor.undo();
      }
      if (which.taken.own) now.current.undoOwn();
      setProposal({ ...which, state: "left", taken: undefined });
    },
    [setProposal],
  );

  /** Once more on the board, as the keyboard is now. */
  const again = useCallback(
    (which: Proposal) => {
      const next: Proposal = {
        ...which,
        state: "waiting",
        taken: undefined,
        parts: partsOf(now.current, which),
      };
      setProposal(next);
      show(next);
    },
    [setProposal, show],
  );

  // ---- The tools ------------------------------------------------------------------------

  const pictureOf = useCallback((which: Proposal) => {
    const { context, keymap } = now.current;
    if (!keymap) return undefined;
    const { changes } = readProposal(now.current, which.keys, which.newLayers);
    const all = withNewLayers(keymap, which.newLayers).layers;
    const code = which.code?.own;
    const shown = { ...context, layers: all };
    const picture = drawPicture(
      now.current,
      all.flatMap(({ id, name }, index) => {
        const keys = changes.get(id);
        const soon = newLater(code, now.current.own, id);
        if (!keys && soon.length === 0) return [];
        const legends = new Map(
          [...(keys ?? [])].map(([key, binding]) => {
            const { main, sub } = viewBinding(binding, shown);
            return [key, { main, sub }];
          }),
        );
        for (const { key, layerId, text } of code?.later ?? []) {
          if (layerId !== id || !soon.includes(key)) continue;
          const { main, sub } = viewLater(text, code!, shown);
          legends.set(key, { main, sub });
        }
        return [{ index, name, marks: new Set(legends.keys()), legends }];
      }),
    );
    return {
      ...picture,
      code: codeOf(now.current, which),
      proposal: {
        id: which.id,
        title: which.title,
        why: which.why,
        count: which.keys.length + (which.code?.own.later.length ?? 0),
        state: which.state === "replaced" ? "left" : which.state,
        needsBuild: which.code?.needsBuild || undefined,
      },
    };
  }, []);

  const lastWord = () => {
    const current = proposalRef.current;
    if (!current) return undefined;
    const { title } = current;
    return {
      waiting: `Your proposal "${title}" is on the board and waits for the person.`,
      unsaved: `The person took your proposal "${title}". It is not saved until they press Save.`,
      saved: `The person took your proposal "${title}" and saved it.`,
      "in-code": `The person took your proposal "${title}". It works after they have built their firmware with it.`,
      undone: `The person took your proposal "${title}" and changed it back.`,
      left: `The person did not take your proposal "${title}".`,
      replaced: `Your proposal "${title}" was replaced by a newer one.`,
    }[standingOf(now.current, current)];
  };

  const run = useCallback<RunTool>(
    async (name, input): Promise<ToolResult> => {
      const model = now.current;
      if (!model.isReady || !model.keymap) {
        return {
          isError: true,
          text: "No keyboard is open in Wafer Studio. Ask the person to connect it, or to open one of the demo keyboards.",
        };
      }
      switch (name) {
        case "read_keyboard":
          return {
            text: describeKeyboard(model, lastWord()),
            board: drawPicture(model, [{ index: model.at }]),
          };
        case "propose_keys": {
          const { title, why, keys, new_layers } = (input ?? {}) as {
            title?: string;
            why?: string;
            keys?: ProposedKey[];
            new_layers?: string[];
          };
          if (!Array.isArray(keys) || keys.length === 0) {
            return {
              isError: true,
              text: "There are no keys in this proposal.",
            };
          }
          const newLayers = (new_layers ?? [])
            .map((entry) => String(entry).trim().slice(0, 20))
            .filter(Boolean);
          const wanted = keys.map((entry) => ({
            layer: Number(entry.layer),
            key: Number(entry.key),
            binding: String(entry.binding),
          }));
          const { problems } = readProposal(model, wanted, newLayers);
          if (problems.length > 0) {
            return {
              isError: true,
              text: `Nothing is shown yet. Correct this and send the whole proposal again:\n${problems.slice(0, 20).join("\n")}`,
            };
          }
          const parts = partsOf(model, { keys: wanted, newLayers });
          const count = keyCount(parts);
          const same = wanted.length - count;
          if (count === 0 && newLayers.length === 0) {
            // Nothing to decide, but people want to see where it is.
            const [{ layer }] = wanted;
            const lit = wanted.filter((entry) => entry.layer === layer);
            model.setPlace("edit");
            model.setPreview(undefined);
            model.setBench("ask");
            model.setPointing({
              layerIndex: layer,
              keys: new Set(lit.map(({ key }) => key)),
              say: "",
            });
            return {
              text: `The keyboard does all of this already, so there is nothing to change. The keys are lit on the board, on layer ${layer} "${model.layers[layer]?.name ?? ""}". Tell the person that it is there and how to reach it.`,
            };
          }
          const next: Proposal = {
            id: newId(),
            title: String(title || "A proposal").slice(0, 80),
            why: why ? String(why).slice(0, 400) : undefined,
            keys: wanted,
            newLayers,
            parts,
            state: "waiting",
          };
          setProposal(next);
          latest.current.proposal = next;
          model.setPlace("edit");
          model.setBench("ask");
          show(next);
          return {
            text: `It is on the board: "${next.title}", ${count} ${count === 1 ? "key" : "keys"}.${same > 0 ? ` ${same} of yours did this already.` : ""} Nothing is changed yet, the person decides. Tell them in one sentence what it would do.`,
            board: pictureOf(next),
          };
        }
        case "read_code": {
          const { conf, keymap } = model.filesOf(model.keymap, model.own);
          const word = lastWord();
          return {
            text: [
              word,
              `${keymap.name}:\n${keymap.text}`,
              conf.text
                ? `${conf.name}:\n${conf.text}`
                : `${conf.name} has no lines from here.`,
            ]
              .filter(Boolean)
              .join("\n\n"),
          };
        }
        case "write_code": {
          const { title, why, edits, keys, keymap, conf } = (input ?? {}) as {
            title?: string;
            why?: string;
            edits?: Edit[];
            keys?: ProposedKey[];
            keymap?: string;
            conf?: string;
          };
          const files = model.filesOf(model.keymap, model.own);
          const based =
            keymap === undefined
              ? applyKeys(files.keymap, keys ?? [])
              : {
                  text: keymap,
                  problems: keys?.length
                    ? ["keys: with a whole keymap, put them into it."]
                    : [],
                };
          const edited = applyEdits(based.text, edits ?? []);
          const changed = {
            text: edited.text,
            problems: [...based.problems, ...edited.problems],
          };
          const reading =
            changed.problems.length > 0
              ? undefined
              : readCode(model, changed.text, conf ?? files.conf.text);
          const problems = reading?.problems ?? changed.problems;
          if (!reading || problems.length > 0) {
            return {
              isError: true,
              text: `Nothing is shown yet. Correct this and send it again:\n${problems.slice(0, 20).join("\n")}`,
            };
          }
          if (
            reading.keys.length +
              reading.newLayers.length +
              reading.renames.length ===
              0 &&
            !reading.needsBuild
          ) {
            return { isError: true, text: "This changes nothing in the file." };
          }
          const next: Proposal = {
            id: newId(),
            title: String(title || "New code").slice(0, 80),
            why: why ? String(why).slice(0, 400) : undefined,
            keys: reading.keys,
            newLayers: reading.newLayers,
            code: {
              own: reading.own,
              renames: reading.renames,
              needsBuild: reading.needsBuild,
            },
            parts: [],
            state: "waiting",
          };
          next.parts = partsOf(model, next);
          setProposal(next);
          latest.current.proposal = next;
          model.setPlace("edit");
          model.setBench("ask");
          model.setCodeOpen(true);
          show(next);
          const code = codeOf(model, next);
          return {
            text: `The code is on the screen: "${next.title}", ${code?.added ?? 0} new lines and ${code?.removed ?? 0} gone. ${
              reading.needsBuild
                ? reading.keys.length > 0
                  ? "Some keys work as soon as the person takes it, the rest after their next firmware build."
                  : "It works after the person has built their firmware with it."
                : "All of it works as soon as the person takes it."
            } Studio checked brackets, names and numbers, the build has the last word. The person decides. Tell them in one sentence what it does.`,
            board: pictureOf(next),
          };
        }
        case "build_recipe": {
          const { text, problems } = addRecipe(model, input as RecipeInput);
          if (problems.length > 0) {
            return { isError: true, text: problems.join("\n") };
          }
          setBuiltCount((count) => count + 1);
          latest.current.built =
            (input as RecipeInput).name || (input as RecipeInput).kind;
          return { text };
        }
        case "show_keys": {
          const {
            layer = 0,
            keys,
            say,
          } = (input ?? {}) as {
            layer?: number;
            keys?: number[];
            say?: string;
          };
          const lit = new Set(
            (keys ?? []).filter((key) => model.shape.keys[key]),
          );
          if (lit.size === 0 || !model.layers[layer]) {
            return { isError: true, text: "There are no such keys." };
          }
          const sentence = String(say ?? "").slice(0, 240);
          model.setPlace("edit");
          model.setPreview(undefined);
          model.setBench("ask");
          model.setPointing({ layerIndex: layer, keys: lit, say: sentence });
          return {
            text: "The keys are lit on the board.",
            board: {
              ...drawPicture(model, [{ index: layer, marks: lit }], "lit"),
              say: sentence,
            },
          };
        }
        case "decide": {
          // Only the board inside a chat calls this, for a button a person pressed.
          const { proposal: id, take: isTaken } = (input ?? {}) as {
            proposal?: string;
            take?: boolean;
          };
          const current = proposalRef.current;
          if (!current || current.id !== id || current.state !== "waiting") {
            return {
              isError: true,
              text: "This proposal is not open any more.",
            };
          }
          if (!isTaken) leave();
          else {
            const problem = await take();
            if (problem) return { isError: true, text: problem };
          }
          return {
            text: lastWord() ?? "",
            board: pictureOf(proposalRef.current ?? current),
          };
        }
        default:
          return { isError: true, text: `There is no tool called ${name}.` };
      }
    },
    [leave, pictureOf, setProposal, show, take],
  );

  // ---- Talking -------------------------------------------------------------------------------

  const system = useCallback(() => {
    const language = navigator.language || "en";
    return `${contract.about}\n\nYou sit in the panel of Wafer Studio, next to the board. Answer in the language they write in, and in ${language} when you cannot tell. Two sentences are usually enough, no lists, no headings, no Markdown. If the wish is clear, propose at once and do not ask first.`;
  }, []);

  const ask = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (!question || !provider || stopper.current) return;
      const control = new AbortController();
      stopper.current = control;
      latest.current = {};
      const history = [
        ...talk,
        { id: newId(), role: "user" as const, text: question },
      ];
      setTalk(history);
      setIsBusy(true);
      setSaying("");
      setDoing("Reading your question");
      try {
        const answer = await provider.ask({
          system: `${system()}\n\nThe keyboard right now:\n${describeKeyboard(now.current, lastWord())}`,
          messages: history
            .filter(({ isProblem }) => !isProblem)
            .map(({ role, text: said }) => ({ role, text: said || "(done)" })),
          signal: control.signal,
          onText: (text) => setSaying(text),
          run: async (name, input, signal) => {
            setDoing(DOING[name] ?? "Working on it");
            const result = await run(name, input, signal);
            // It is told what does not fit, and sends the whole of it again.
            setDoing(result.isError ? "Correcting it" : "Thinking");
            return result;
          },
        });
        setTalk((before) => [
          ...before,
          {
            id: newId(),
            role: "assistant",
            text: answer.trim(),
            ...latest.current,
          },
        ]);
      } catch (cause) {
        if (!control.signal.aborted) {
          setTalk((before) => [
            ...before,
            {
              id: newId(),
              role: "assistant",
              isProblem: true,
              text:
                cause instanceof ProviderError
                  ? cause.message
                  : "That did not work. Ask again.",
              next: cause instanceof ProviderError ? cause.next : undefined,
              ...latest.current,
            },
          ]);
        }
      } finally {
        stopper.current = undefined;
        setIsBusy(false);
        setDoing("");
        setSaying("");
      }
    },
    [provider, run, system, talk],
  );

  const stop = useCallback(() => stopper.current?.abort(), []);
  const clear = useCallback(() => {
    stop();
    setTalk([]);
    if (proposalRef.current?.state === "waiting") leave();
  }, [leave, stop]);

  /** What a chat without a connection needs to know, for the clipboard. */
  const forElsewhere = useCallback(
    (question: string) =>
      [
        contract.about,
        describeKeyboard(now.current, lastWord()),
        `The file, as it is now:\n\`\`\`\n${now.current.keymap ? now.current.filesOf(now.current.keymap, now.current.own).keymap.text : ""}\`\`\``,
        `You are not connected to Wafer Studio, so there are no tools. For keys that the keyboard can already do, end your answer with one block of JSON and nothing after it, in this form:\n\`\`\`json\n{"title": "Arrows under the right hand", "why": "One sentence for me", "new_layers": [], "keys": [{"layer": 1, "key": 18, "binding": "&kp LEFT"}]}\n\`\`\`\nFor macros, combos and everything else, end it with the whole .keymap in one block of code instead. I paste your answer into Studio.`,
        `What I want: ${question || "(ask me what I want to change)"}`,
      ].join("\n\n"),
    [],
  );

  /** Something that happened in a chat elsewhere. */
  const note = useCallback((entry: Omit<Said, "id">) => {
    setTalk((before) => [...before, { ...entry, id: newId() }]);
  }, []);

  return {
    accept,
    again,
    ask,
    builtCount,
    canTakeBack,
    choice,
    clear,
    compare,
    doing,
    forElsewhere,
    isBusy,
    leave,
    lookAt,
    note,
    page,
    proposal,
    provider,
    run,
    saying,
    setChoice,
    show,
    stop,
    take,
    takeBack,
    talk,
  };
}

export type Assistant = ReturnType<typeof useAssistant>;
