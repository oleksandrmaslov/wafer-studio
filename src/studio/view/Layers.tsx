// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { Plus } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { layerName } from "../model/view";
import type { StudioModel } from "../useStudio";
import { Gesture } from "../workshop/gestures";
import { Button, Kbd } from "./kit";
import { Pill } from "./Pill";
import { stepsTo, upperFirst } from "./words";

/** The layers, each with the key that opens it. */
export function Layers({
  studio,
  onMenu,
}: {
  studio: StudioModel;
  onMenu: (x: number, y: number) => void;
}) {
  const {
    boardLayer,
    chooseLayer,
    editor,
    layers,
    reachOf,
    renaming,
    setRenaming,
    adding,
    firmware,
    goTo,
    preview,
    setAdding,
    setRoom,
  } = studio;
  const { changed, isBusy, keymap } = editor;
  const list = useRef<HTMLOListElement>(null);
  const [drop, setDrop] = useState<{ from: number; to: number }>();

  /** On right now, on the keyboard itself. */
  const isOn = (id: number) =>
    id !== layers[0]?.id && Boolean(firmware.live?.on.includes(id));

  const move = (from: number, to: number) =>
    void editor.moveLayer(from, to).then(() => chooseLayer(to));

  const onPointerDown = (from: number, event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    const startX = event.clientX;
    let to = from;
    let moving = false;
    const follow = (next: globalThis.PointerEvent) => {
      if (!moving && Math.abs(next.clientX - startX) < 7) return;
      moving = true;
      const items = [...(list.current?.querySelectorAll("[data-layer]") ?? [])];
      const at = items.findIndex(
        (item) => next.clientX < item.getBoundingClientRect().right,
      );
      to = at < 0 ? items.length - 1 : at;
      setDrop({ from, to });
    };
    const end = (last: globalThis.PointerEvent) => {
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      setDrop(undefined);
      if (last.type === "pointerup" && moving && to !== from) move(from, to);
    };
    window.addEventListener("pointermove", follow);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  const onKeyDown = (index: number, event: KeyboardEvent) => {
    if (event.key === "F2") setRenaming(true);
    if (!event.altKey) return;
    const to = { ArrowLeft: index - 1, ArrowRight: index + 1 }[event.key];
    if (to === undefined || to < 0 || to >= layers.length) return;
    event.preventDefault();
    event.stopPropagation();
    move(index, to);
  };

  return (
    <nav className="layers" aria-label="Layers">
      <ol ref={list}>
        <Pill
          as="li"
          chosen=".layer[data-open]"
          now={`${boardLayer} ${renaming} ${layers.map(({ id, name }) => `${id}${name}`).join()} ${[...changed.keys()].join()} ${preview?.newLayer ?? ""}`}
          accent
        />
        {layers.map((layer, index) => {
          const isOpen =
            index === boardLayer && preview?.newLayer === undefined;
          const film = changed.get(layer.id)?.size ?? 0;
          const steps = stepsTo(studio, index);
          return (
            <li
              key={layer.id}
              data-layer={index}
              data-carried={drop?.from === index ? "" : undefined}
              data-over={
                drop && drop.to === index && drop.from !== index
                  ? drop.from > index
                    ? "before"
                    : "after"
                  : undefined
              }
            >
              {isOpen && renaming ? (
                <label className="layer" data-open="">
                  <input
                    autoFocus
                    defaultValue={layer.name}
                    maxLength={keymap?.maxLayerNameLength || 16}
                    aria-label="Name of the layer"
                    onFocus={(event) => event.target.select()}
                    onBlur={(event) => {
                      setRenaming(false);
                      const name = event.target.value.trim();
                      if (name !== layer.name) {
                        void editor.renameLayer(index, name);
                      }
                    }}
                    onKeyDown={(event) => {
                      event.stopPropagation();
                      if (event.key === "Enter") event.currentTarget.blur();
                      if (event.key === "Escape") {
                        event.currentTarget.value = layer.name;
                        event.currentTarget.blur();
                      }
                    }}
                  />
                </label>
              ) : (
                <button
                  type="button"
                  className="layer"
                  data-open={isOpen ? "" : undefined}
                  data-on={isOn(layer.id) ? "" : undefined}
                  aria-current={isOpen || undefined}
                  title={`${index > 0 && steps.length === 0 && !studio.togetherOf(index) ? "No key opens it yet" : upperFirst(reachOf(index, true))}. Double-click to rename it, drag it to change the order.`}
                  onClick={() => chooseLayer(index)}
                  onDoubleClick={() => setRenaming(true)}
                  onPointerDown={(event) => onPointerDown(index, event)}
                  onKeyDown={(event) => onKeyDown(index, event)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    chooseLayer(index);
                    onMenu(event.clientX, event.clientY);
                  }}
                >
                  <span>{layerName(layers, layer.id)}</span>
                  {film > 0 && (
                    <i role="img" aria-label={`, ${film} not saved`} />
                  )}
                  {steps.map(({ text, gesture }, step) =>
                    text === undefined ? (
                      <Gesture key={step} kind={gesture} />
                    ) : (
                      <Kbd key={step}>{text}</Kbd>
                    ),
                  )}
                </button>
              )}
            </li>
          );
        })}
        {preview?.newLayer !== undefined && (
          <li>
            <span className="layer" data-open="" data-ghost="">
              <span>{preview.newLayer}</span>
            </span>
          </li>
        )}
      </ol>
      <Button
        square
        aria-label="Add a layer"
        aria-pressed={adding !== undefined}
        disabled={isBusy}
        title="Add a layer"
        onClick={() => {
          goTo("ready");
          setRoom("layer");
          setAdding("");
        }}
      >
        <Plus size={18} aria-hidden="true" />
      </Button>
    </nav>
  );
}
