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

/** The key stays as it is, only its hold is told from its tap in another way. */
export const sayTuned = (name: string) => `another timing, ${name}. ${SOON}`;
/** Mouse buttons, for a firmware that was built without a mouse. */
const CLICKS: Readonly<Record<string, string>> = {
  LCLK: "Left click",
  RCLK: "Right click",
  MCLK: "Middle click",
  MB4: "Back",
  MB5: "Forward",
};
/** ZMK has these, only no app may set them. */
const MOVING = /^&(mmv|msc) (?:MOVE|SCRL)_(LEFT|RIGHT|UP|DOWN)$/;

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
  const moving = MOVING.exec(text);
  if (moving) {
    const [, what, where] = moving;
    const main = what === "mmv" ? "Mouse" : "Scroll";
    const sub = where.toLowerCase();
    return {
      kind: "action",
      main,
      sub,
      char: false,
      title: `${what === "mmv" ? "Move the mouse" : "Scroll"} ${sub}. ${SOON}`,
    };
  }
  const click = CLICKS[text.replace(/^&mkp /, "")];
  if (click) {
    return {
      kind: "action",
      main: click,
      char: false,
      title: `${click}. ${SOON}`,
    };
  }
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
