// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Keymap } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { readBindingText } from "../model/keymapFile";
import {
  bindingsOf,
  calculate,
  everyNode,
  parseTree,
  textOf,
  type Node,
} from "../model/keymapSource";
import { layerName, viewBinding, type ViewContext } from "../model/view";
import type { GestureKind } from "../workshop/gestures";

/** Something that is in the firmware and that ZMK Studio never tells. */
export interface Found {
  id: string;
  gesture: GestureKind;
  name: string;
  say: string;
}

/** These layers together open that one, all as ids. */
export interface Condition {
  all: number[];
  opens: number;
}

export interface Tree {
  root: Node;
  conditions: Condition[];
}

const numbers = (node: Node, prop: string): number[] =>
  (node.props.get(prop) ?? "")
    .replace(/[<>,]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((cell) => calculate(cell, () => undefined) ?? NaN)
    .filter(Number.isFinite);

const isOf = (node: Node, compatible: string) =>
  (node.props.get("compatible") ?? "").includes(`"${compatible}`);

export function readTree(text: string): Tree {
  const root = parseTree(text);
  return {
    root,
    conditions: everyNode(root)
      .filter((node) => isOf(node, "zmk,conditional-layers"))
      .flatMap(({ children }) => children)
      .map((node) => ({
        all: numbers(node, "if-layers"),
        opens: numbers(node, "then-layer")[0],
      }))
      .filter(({ all, opens }) => all.length > 0 && opens !== undefined),
  };
}

/** Timing as ZMK has it, so only what somebody changed is worth a line. */
const STOCK: Readonly<Record<string, { term: number; flavor: string }>> = {
  mt: { term: 200, flavor: "hold-preferred" },
  lt: { term: 200, flavor: "tap-preferred" },
};
/** Comes with ZMK, nobody has built it. */
const STOCK_MORPHS = new Set(["gresc"]);

export function findIn(
  { root, conditions }: Tree,
  keymap: Keymap,
  context: ViewContext,
): Found[] {
  const { catalog } = context;
  const nodes = everyNode(root);

  const sayBinding = ([ref, ...values]: string[]): string => {
    const text = `&${ref} ${values.join(" ")}`.trim();
    const binding = readBindingText(text, keymap, catalog);
    if (binding) return viewBinding(binding, context).title;
    const node = nodes.find(({ labels }) => labels.includes(ref));
    return (node && textOf(node, "display-name")) ?? ref;
  };
  const sayAll = (node: Node, prop = "bindings") =>
    bindingsOf(node.props.get(prop) ?? "").map(sayBinding);
  const keyName = (position: number) => {
    const binding = keymap.layers[0]?.bindings[position];
    const name = binding && viewBinding(binding, context).main;
    return name || `key ${position + 1}`;
  };
  const nameOf = (node: Node) =>
    textOf(node, "display-name") ?? node.name.replace(/_/g, " ");
  const layer = (id: number) => layerName(context.layers, id);

  const combos = nodes
    .filter((node) => isOf(node, "zmk,combos"))
    .flatMap(({ children }) => children)
    .map((node): Found => {
      const keys = numbers(node, "key-positions").map(keyName);
      return {
        id: `combo ${node.name}`,
        gesture: "combo",
        name: keys.join(" + "),
        say: sayAll(node).join(", "),
      };
    });

  const together = conditions.map(
    ({ all, opens }): Found => ({
      id: `layers ${opens}`,
      gesture: "overlap",
      name: all.map(layer).join(" + "),
      say: `Opens ${layer(opens)}`,
    }),
  );

  const behaviors = nodes.flatMap((node): Found[] => {
    const id = `${node.name}`;
    const label = node.labels[0] ?? "";
    if (isOf(node, "zmk,behavior-macro")) {
      const steps = sayAll(node).filter((step) => !/^macro/i.test(step));
      const shown = steps.slice(0, 6).join(", ");
      return [
        {
          id,
          gesture: "macro",
          name: nameOf(node),
          say: steps.length > 6 ? `${shown} and more` : shown,
        },
      ];
    }
    if (isOf(node, "zmk,behavior-tap-dance")) {
      return [
        {
          id,
          gesture: "tap-dance",
          name: nameOf(node),
          say: sayAll(node)
            .map((what, index) => `${index + 1}× ${what}`)
            .join(", "),
        },
      ];
    }
    if (isOf(node, "zmk,behavior-mod-morph") && !STOCK_MORPHS.has(label)) {
      const [plain, other] = sayAll(node);
      return [
        {
          id,
          gesture: "morph",
          name: nameOf(node),
          say: `${plain}, with a modifier ${other}`,
        },
      ];
    }
    if (isOf(node, "zmk,behavior-hold-tap")) {
      const [term] = numbers(node, "tapping-term-ms");
      const flavor = textOf(node, "flavor") ?? "hold-preferred";
      const stock = STOCK[label];
      if (stock && stock.term === term && stock.flavor === flavor) return [];
      return [
        {
          id,
          gesture: "timing",
          name: nameOf(node),
          say: `Counts as held after ${term} ms, ${flavor}`,
        },
      ];
    }
    return [];
  });

  const knobs = nodes
    .filter((node) => node.props.has("sensor-bindings"))
    .map(
      (node): Found => ({
        id: `knob ${node.name}`,
        gesture: "knob",
        name: `Knob on ${nameOf(node)}`,
        say: [...new Set(sayAll(node, "sensor-bindings"))].join(", "),
      }),
    );

  return [...combos, ...behaviors, ...together, ...knobs];
}
