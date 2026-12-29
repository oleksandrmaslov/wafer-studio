// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { readIntent } from "../model/intent";
import { readBindingText } from "../model/keymapFile";
import { viewBinding } from "../model/view";
import type { StudioModel } from "../useStudio";
import { withNodes, writeDevicetree } from "../workshop/devicetree";
import {
  missing,
  nameOf,
  newId,
  newRecipe,
  readRecipes,
  storeRecipes,
  type Doing,
  type Mod,
  type Recipe,
  type StartId,
  type Step,
  type Turn,
} from "../workshop/model";
import { makeWords } from "../workshop/store";

export interface RecipeInput {
  kind:
    | "combo"
    | "macro"
    | "tap-dance"
    | "mod-morph"
    | "hold-tap"
    | "home-row"
    | "sticky"
    | "knob"
    | "conditional-layer";
  name?: string;
  keys?: number[];
  does?: string;
  layers?: number[];
  steps?: {
    text?: string;
    tap?: string;
    press?: string;
    release?: string;
    wait?: number;
    let_go?: boolean;
  }[];
  taps?: string[];
  plain?: string;
  other?: string;
  mods?: Mod[];
  flavor?:
    | "balanced"
    | "hold-preferred"
    | "tap-preferred"
    | "tap-unless-interrupted";
  other_hand?: boolean;
  within_ms?: number;
  idle_ms?: number;
  sticks?: "key" | "layer";
  knob?: number;
  turns?: { layer: number; left?: string; right?: string }[];
  while?: number[];
  opens?: number;
}

/** What the Firmware tab calls it. */
const START: Partial<Record<RecipeInput["kind"], StartId>> = {
  knob: "encoder",
  "conditional-layer": "conditional",
};

/** How what was built goes on a key: its name, and what it needs behind it. */
function bindingsIn(code: string): string[] {
  const found = code.matchAll(
    /(\w+): \w+ \{[^{}]*?#binding-cells = <(\d)>;[^{}]*?\}/g,
  );
  return [...found].map(([node, name, cells]) => {
    if (cells === "0") return `&${name}`;
    if (cells === "2") return `&${name} LSHFT F`;
    return node.includes("<&mo>") ? `&${name} 1` : `&${name} LSHFT`;
  });
}

/**
 * Puts what an assistant thought of into the Firmware tab, the same thing a person
 * would have put together there, so it can be changed there as well.
 */
export function addRecipe(
  studio: StudioModel,
  input: RecipeInput,
): { text: string; problems: string[] } {
  const { catalog, context, keymap, layers, shape } = studio;
  const serial = studio.connection.device?.serial;
  const before = readRecipes(serial);
  const problems: string[] = [];
  if (!keymap) return { text: "", problems: ["No keyboard is open."] };

  const doing = (text: string | undefined, what: string): Doing | undefined => {
    if (!text) {
      problems.push(`${what} is missing.`);
      return undefined;
    }
    const full = text.trim().replace(/^(?!&)/, "&");
    const built = before.find(
      ({ node }) => node && node === full.slice(1).split(" ")[0],
    );
    if (built) return { kind: "made", recipeId: built.id };
    const binding = readBindingText(full, keymap, catalog);
    if (!binding) {
      problems.push(`${what}: cannot read "${full}" for this firmware.`);
      return undefined;
    }
    const intent = readIntent(binding, catalog);
    if (intent.kind === "press") {
      return { kind: "key", usage: intent.usage, mode: intent.mode };
    }
    if (intent.kind === "layer") {
      return { kind: "layer", layerId: intent.layerId, mode: intent.mode };
    }
    if (intent.kind === "none") return { kind: "nothing" };
    return {
      kind: "own",
      text: full,
      label: viewBinding(binding, context).title,
    };
  };

  const layerIdOf = (index: number | undefined, what: string) => {
    const id = index === undefined ? undefined : layers[index]?.id;
    if (id === undefined) {
      problems.push(`${what}: there is no layer ${index ?? "given"}.`);
    }
    return id;
  };

  const base = newRecipe(
    START[input.kind] ?? (input.kind as StartId),
    shape,
    layers.map(({ id }) => id),
  );
  let recipe: Recipe = {
    ...base,
    name: input.name?.slice(0, 40) ?? base.name,
  };
  switch (recipe.kind) {
    case "combo": {
      const positions = [...new Set(input.keys ?? [])];
      if (positions.length < 2)
        problems.push("A combo needs two keys or more.");
      const strange = positions.filter((key) => !shape.keys[key]);
      if (strange.length > 0) {
        problems.push(`There is no key ${strange.join(", ")}.`);
      }
      recipe = {
        ...recipe,
        positions,
        doing: doing(input.does, "does"),
        layerIds: (input.layers ?? []).flatMap((index) =>
          layers[index] ? [layers[index].id] : [],
        ),
        timeoutMs: input.within_ms ?? recipe.timeoutMs,
        idleMs: input.idle_ms,
      };
      break;
    }
    case "macro": {
      const steps = (input.steps ?? []).flatMap((step, index): Step[] => {
        const id = newId();
        if (step.text !== undefined) {
          return [{ id, kind: "text", text: step.text }];
        }
        if (step.let_go) return [{ id, kind: "let-go" }];
        if (step.wait !== undefined)
          return [{ id, kind: "wait", ms: step.wait }];
        for (const kind of ["tap", "press", "release"] as const) {
          if (step[kind]) {
            return [
              { id, kind, doing: doing(step[kind], `step ${index + 1}`) },
            ];
          }
        }
        problems.push(`Step ${index + 1} does nothing.`);
        return [];
      });
      if (steps.length === 0) problems.push("A macro needs steps.");
      recipe = { ...recipe, steps };
      break;
    }
    case "tap-dance":
      if ((input.taps?.length ?? 0) < 2) {
        problems.push("A tap dance needs two taps or more.");
      }
      recipe = {
        ...recipe,
        taps: (input.taps ?? []).map((text, index) =>
          doing(text, `tap ${index + 1}`),
        ),
        termMs: input.within_ms ?? recipe.termMs,
      };
      break;
    case "mod-morph":
      recipe = {
        ...recipe,
        plain: doing(input.plain, "plain"),
        other: doing(input.other, "other"),
        mods: input.mods?.length ? input.mods : recipe.mods,
      };
      break;
    case "hold-tap":
      recipe = {
        ...recipe,
        flavor: input.flavor ?? recipe.flavor,
        termMs: input.within_ms ?? recipe.termMs,
        idleMs: input.idle_ms ?? recipe.idleMs,
        ...(input.other_hand && {
          others: { kind: "other-hand" },
          onRelease: true,
        }),
      };
      break;
    case "sticky":
      recipe = {
        ...recipe,
        what: input.sticks ?? recipe.what,
        releaseAfterMs: input.within_ms ?? recipe.releaseAfterMs,
      };
      break;
    case "encoder": {
      const turns: Record<number, Turn> = {};
      for (const { layer, left, right } of input.turns ?? []) {
        const id = layerIdOf(layer, "turns");
        if (id === undefined) continue;
        turns[id] = {
          left: doing(left, `left on layer ${layer}`),
          right: doing(right, `right on layer ${layer}`),
        };
      }
      if (!input.turns?.length) problems.push("A knob needs turns.");
      recipe = { ...recipe, knob: input.knob ?? 0, turns };
      break;
    }
    case "conditional":
      recipe = {
        ...recipe,
        whileIds: (input.while ?? []).flatMap(
          (index) => layerIdOf(index, "while") ?? [],
        ),
        openId: layerIdOf(input.opens, "opens"),
      };
      break;
  }
  if (problems.length > 0) return { text: "", problems };

  const label = (position: number) =>
    studio.keysOf(0)[position]?.view.main || `key ${position}`;
  const all = withNodes(
    [...before, recipe],
    makeWords(context, [...before, recipe], label),
  );
  const words = makeWords(context, all, label);
  const made = all[all.length - 1];
  const lack = missing(made, words);
  if (lack) return { text: "", problems: [lack] };
  storeRecipes(serial, all);
  const { text, includes, conf } = writeDevicetree([made], words);
  const onKeys = bindingsIn(text);
  return {
    problems,
    text: [
      `"${nameOf(made, words)}" is in the Firmware tab of Wafer Studio. The person has to build the firmware once: the code goes into their .keymap file, above "keymap {".`,
      includes.length > 0
        ? `At the top of the file: ${includes.join(" ")}`
        : "",
      conf.length > 0 ? `In the .conf file: ${conf.join(" ")}` : "",
      onKeys.length > 0
        ? `On a key it is ${onKeys.join(" or ")}${onKeys.length === 2 && made.kind === "hold-tap" ? " (one for each hand; what it holds comes first, then the letter)" : ""}. Either they write that into a layer in the file before they build, or you propose it with propose_keys once the new firmware is on the keyboard. Ask which key, if they did not say.`
        : "It needs no key of its own.",
      text,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}
