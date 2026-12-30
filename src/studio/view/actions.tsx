// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

// Lists of actions with an icon each, no components.
/* eslint-disable react-refresh/only-export-components */

import {
  Ban,
  BoxSelect,
  Copy,
  CopyPlus,
  FlipHorizontal2,
  Keyboard,
  PencilLine,
  Trash2,
} from "lucide-react";
import type { Intent } from "../model/intent";
import { layerName, viewIntent } from "../model/view";
import type { StudioModel } from "../useStudio";
import type { Action } from "./kit";

const NOTHING: Intent = { kind: "none" };

/** What else can be done with the chosen keys, under the panel and at the pointer. */
export function keyActions(studio: StudioModel): Action[] {
  const {
    apply,
    at,
    catalog,
    context,
    mirror,
    mirrorTargets,
    primaryIntent = NOTHING,
    selected,
    setPlacing,
  } = studio;
  const many = selected.size > 1;
  return [
    {
      id: "through",
      label: "See-through",
      long: "Use the layer below",
      icon: <BoxSelect size={18} aria-hidden="true" />,
      keys: "Del",
      title:
        at === 0
          ? "There is no layer under this one"
          : "Use what the layer below has here",
      isOn: primaryIntent.kind === "through" && !many,
      disabled: at === 0 || catalog.through === undefined,
      onUse: () =>
        apply("changing a key", selected, () => ({ kind: "through" })),
    },
    {
      id: "none",
      label: "Nothing",
      long: "Do nothing",
      icon: <Ban size={18} aria-hidden="true" />,
      title: "The key does nothing",
      isOn: primaryIntent.kind === "none" && !many,
      disabled: catalog.none === undefined,
      onUse: () => apply("changing a key", selected, () => ({ kind: "none" })),
    },
    {
      id: "copy",
      label: "Copy to",
      long: "Copy to other keys",
      icon: <CopyPlus size={18} aria-hidden="true" />,
      title: "Click other keys to give them the same",
      disabled: many,
      onUse: () =>
        setPlacing({
          label: viewIntent(primaryIntent, context).title,
          once: false,
          make: () => primaryIntent,
        }),
    },
    {
      id: "mirror",
      label: "Mirror",
      long: "Mirror to the other half",
      icon: <FlipHorizontal2 size={18} aria-hidden="true" />,
      title: "Do the same on the other half. Left Shift becomes right Shift.",
      disabled: mirrorTargets.length === 0,
      onUse: mirror,
    },
  ];
}

/** What can be done with the open layer, under the panel and at the pointer. */
export function layerActions(studio: StudioModel): Action[] {
  const {
    at,
    editor,
    keymap,
    layers,
    order,
    pick,
    removeLayer,
    setLayerIndex,
    setListening,
    setRenaming,
    setTarget,
  } = studio;
  const isFull = keymap?.availableLayers === 0;
  const name = layers[at] ? layerName(layers, layers[at].id) : "the layer";
  return [
    {
      id: "rename",
      label: "Rename",
      icon: <PencilLine size={18} aria-hidden="true" />,
      title: `Give ${name} another name`,
      keys: "F2",
      onUse: () => setRenaming(true),
    },
    {
      id: "type",
      label: "Type it",
      long: "Fill it by typing",
      icon: <Keyboard size={18} aria-hidden="true" />,
      title: `Fill ${name} by typing it, key by key`,
      onUse: () => {
        pick([order[0]], order[0]);
        setTarget("tap");
        setListening("all");
      },
    },
    {
      id: "duplicate",
      label: "Duplicate",
      icon: <Copy size={18} aria-hidden="true" />,
      title: isFull
        ? "This keyboard has no room for more layers"
        : `Make a copy of ${name}`,
      disabled: isFull || editor.isBusy,
      onUse: () =>
        void editor
          .addLayer(at)
          .then((index) => index !== undefined && setLayerIndex(index)),
    },
    {
      id: "remove",
      label: "Remove",
      icon: <Trash2 size={18} aria-hidden="true" />,
      title: `Remove ${name}. Undo brings it back.`,
      isDanger: true,
      disabled: layers.length < 2 || editor.isBusy,
      onUse: removeLayer,
    },
  ];
}
