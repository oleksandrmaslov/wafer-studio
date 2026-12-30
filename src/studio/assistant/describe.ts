// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { declaredRows } from "../../keyboard/typeThrough";
import { isClosed, isForKnobs } from "../model/firmware";
import { bindingText } from "../model/keymapFile";
import { layerName, profileCount } from "../model/view";
import type { StudioModel } from "../useStudio";
import type { BoardPicture } from "./contract";

/**
 * The keyboard in words for a model: short, and in the language it knows best,
 * which is the one of ZMK itself.
 */
export function describeKeyboard(studio: StudioModel, last?: string): string {
  const { catalog, computer, connection, editor, keymap, layers, shape } =
    studio;
  if (!keymap || !editor.layout) return "No keyboard is open in Wafer Studio.";
  const middle = shape.bounds.x + shape.bounds.width / 2;
  const rows = declaredRows(editor.layout) ?? [studio.order];
  const isSplit = shape.keys.every(
    ({ cx, w }) => Math.abs(cx - middle) > w / 2 + 6,
  );
  const grid = rows.map((row, index) => {
    const left = row.filter((key) => shape.keys[key].cx < middle);
    const right = row.filter((key) => shape.keys[key].cx >= middle);
    const thumbs =
      index === rows.length - 1 && row.length < rows[0].length && isSplit
        ? " (thumbs)"
        : "";
    return isSplit
      ? `${left.join(" ")} | ${right.join(" ")}${thumbs}`
      : row.join(" ");
  });
  const known = Object.values(catalog.behaviors)
    .filter(
      (behavior) => !isClosed(behavior) && !isForKnobs(behavior.displayName),
    )
    .map(
      ({ id }) =>
        bindingText(
          { behaviorId: id, param1: 0, param2: 0 },
          catalog,
          layers,
        ).split(" ")[0],
    );
  const closed = Object.values(catalog.behaviors)
    .filter(isClosed)
    .map(({ displayName }) => displayName);
  const count = profileCount(catalog);

  return [
    `Keyboard: ${connection.device?.name ?? "keyboard"}, ${shape.keys.length} keys${isSplit ? ", two halves" : ""}${connection.device?.isDemo ? " (a demo, nothing is plugged in)" : ""}.`,
    `Computer: ${computer.system}, keyboard language ${computer.language}. Bindings name keys by their place on a US keyboard, as in ZMK.`,
    `Numbers of the keys, row by row${isSplit ? ", left half | right half" : ""}:`,
    ...grid.map((line) => `  ${line}`),
    `Layers: ${layers.length}, room for ${keymap.availableLayers} more. Layer ${studio.at} is open on the screen.`,
    ...layers.map((layer, index) => {
      const reach = index === 0 ? "always on" : studio.reachOf(index);
      const text = rows
        .map((row) =>
          row
            .map(
              (key) =>
                `${key}:${bindingText(layer.bindings[key], catalog, layers).slice(1)}`,
            )
            .join("  "),
        )
        .join("\n  ");
      return `Layer ${index} "${layerName(layers, layer.id)}" (${reach}):\n  ${text}`;
    }),
    `This firmware knows: ${[...new Set(known)].join(" ")}.${count > 0 ? ` &bt BT_SEL 0 to ${count - 1} switches computers.` : ""}`,
    closed.length > 0
      ? `It has these, but they cannot be put on a key while it runs: ${closed.join(", ")}.`
      : "",
    "Combos, macros, tap dances and hold timing are not listed here, read_code shows what is known of them. They need write_code or build_recipe and a new firmware. Layers that only they open look unreachable.",
    editor.changedCount > 0
      ? `${editor.changedCount} keys are changed and not saved yet.`
      : "",
    last ?? "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The same board as a picture for a chat. */
export function drawPicture(
  studio: StudioModel,
  layersToShow: {
    index: number;
    name?: string;
    marks?: ReadonlySet<number>;
    legends?: ReadonlyMap<number, { main: string; sub?: string }>;
  }[],
  how: "changed" | "lit" = "changed",
): BoardPicture {
  const { bounds, keys } = studio.shape;
  const unit = 100;
  const round = (value: number) => Math.round((value / unit) * 1000) / 1000;
  return {
    keyboard: studio.connection.device?.name ?? "Keyboard",
    width: round(bounds.width),
    height: round(bounds.height),
    layers: layersToShow.map(({ index, name, marks, legends }) => {
      const views = studio.keysOf(index);
      const layer = studio.layers[index];
      return {
        name: name ?? (layer ? layerName(studio.layers, layer.id) : "Layer"),
        number: index,
        keys: keys.map((key, position) => {
          const entry = views[position];
          const view =
            entry?.view.kind === "through" ? entry.below : entry?.view;
          const legend = legends?.get(position) ?? {
            main: view?.main ?? "",
            sub: view?.sub ?? view?.how,
          };
          return {
            x: round(key.x - bounds.x),
            y: round(key.y - bounds.y),
            w: round(key.w),
            h: round(key.h),
            ...(key.r && {
              r: key.r,
              rx: round(key.x + key.ox - bounds.x),
              ry: round(key.y + key.oy - bounds.y),
            }),
            main: legend.main,
            ...(legend.sub && { sub: legend.sub }),
            ...(marks?.has(position) && { [how]: true }),
          };
        }),
      };
    }),
  };
}
