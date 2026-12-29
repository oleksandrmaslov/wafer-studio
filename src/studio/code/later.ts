// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { readBindingText } from "../model/keymapFile";
import {
  everyNode,
  parseTree,
  preprocess,
  textOf,
} from "../model/keymapSource";
import { viewBinding, type KeyView, type ViewContext } from "../model/view";
import type { OwnCode } from "./own";

const SOON = "Works after the next firmware build";

/** What the file calls it: its display name, or its name in plain words. */
export function nameIn(head: string, ref: string): string {
  try {
    const node = everyNode(parseTree(preprocess(head).text)).find(
      ({ labels }) => labels.includes(ref),
    );
    const name = node && textOf(node, "display-name");
    if (name) return name;
  } catch {
    // Then its name has to do.
  }
  const words = ref.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A key the firmware does not know yet, as it will be. */
export function viewLater(
  text: string,
  { head }: Pick<OwnCode, "head">,
  context: ViewContext,
): KeyView {
  const [ref, ...values] = text.replace(/^&/, "").split(/\s+(?![^(]*\))/);
  const [first, second] = values;
  const like =
    second !== undefined
      ? `&${/^\d+$/.test(first) ? "lt" : "mt"} ${first} ${second}`
      : first !== undefined
        ? `&${/^\d+$/.test(first) ? "mo" : "kp"} ${first}`
        : undefined;
  const binding =
    like && readBindingText(like, { layers: context.layers }, context.catalog);
  if (binding) {
    const view = viewBinding(binding, context);
    return {
      ...view,
      title: `${view.title}, with ${nameIn(head, ref)}. ${SOON}`,
    };
  }
  const name = nameIn(head, ref);
  return { kind: "action", main: name, char: false, title: `${name}. ${SOON}` };
}
