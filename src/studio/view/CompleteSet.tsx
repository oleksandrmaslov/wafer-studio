// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ArrowRight, Check } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { NOT_YET } from "../assistant/proposal";
import { isMissing, planLayers } from "../model/complete";
import type { Purpose } from "../model/purposes";
import { layerName } from "../model/view";
import type { StudioModel } from "../useStudio";
import { Button } from "./kit";
import { SET, useOpenerContext } from "./layerPages";
import { sayList, upperFirst } from "./words";

/** The way to the set, with what this keyboard still misses. */
export function SetCard({
  studio,
  purposes,
}: {
  studio: StudioModel;
  purposes: readonly Purpose[];
}) {
  const context = useOpenerContext(studio);
  const parts = useMemo(
    () => (context ? planLayers(context, purposes, new Set()).parts : []),
    [context, purposes],
  );
  const missing = parts.filter(
    (part) =>
      isMissing(part) && !(part.isFar && part.purpose.id === "functions"),
  );
  if (missing.length === 0) return null;
  const say = (list: typeof parts) =>
    sayList(
      list.map(({ purpose: { title } }) =>
        /^F/.test(title) ? title : title.toLowerCase(),
      ),
    );
  const there = parts.filter(({ existing }) => existing !== undefined);
  return (
    <button
      type="button"
      className="whole"
      onClick={() => studio.setAdding(SET)}
    >
      <span>
        <b>A complete set</b>
        <small>
          {there.length > 0
            ? `Already there: ${say(there)}. Missing: ${say(missing)}.`
            : `${upperFirst(say(missing))}: layers that work together, opened with your thumbs, the way experienced people build it.`}
        </small>
      </span>
      <ArrowRight size={18} aria-hidden="true" />
    </button>
  );
}

/**
 * Several layers in one go. Every line says what it is for and which key opens
 * it. Pointing at one shows it on the board, and all of them are one undo.
 */
export function CompleteSet({
  studio,
  purposes,
}: {
  studio: StudioModel;
  purposes: readonly Purpose[];
}) {
  const {
    chooseLayer,
    editor,
    keymap,
    layers,
    own,
    setAdding,
    setOwn,
    setPreview,
    setSaid,
  } = studio;
  const room = keymap?.availableLayers ?? 0;
  const context = useOpenerContext(studio);

  /** As many as there is room for, and all of them where there is none. */
  const [without, setWithout] = useState<ReadonlySet<string>>(() => {
    if (!context) return new Set();
    // Nobody who has a row of F keys needs them a second time.
    const own = planLayers(context, purposes, new Set())
      .parts.filter(({ isFar, purpose }) => isFar && purpose.id === "functions")
      .map(({ purpose }) => purpose.id);
    if (room === 0) return new Set(own);
    const all = planLayers(context, purposes, new Set(own)).parts;
    const rest = all.filter(isMissing).slice(room);
    return new Set([...own, ...rest.map(({ purpose }) => purpose.id)]);
  });
  const plan = useMemo(
    () => context && planLayers(context, purposes, without),
    [context, purposes, without],
  );
  const parts = plan?.parts ?? [];
  const wanted = parts.filter(isMissing);
  const [seen, setSeen] = useState<string>();
  const shown =
    wanted.find(({ purpose }) => purpose.id === seen) ?? wanted.at(0);

  useEffect(() => {
    if (!shown?.opener) return;
    setPreview({
      label: shown.purpose.title,
      newLayer: shown.purpose.name,
      changes: new Map([[NOT_YET, shown.keys]]),
      via: shown.opener.keys.map(({ position }) => position),
    });
    return () => setPreview(undefined);
  }, [setPreview, shown]);

  if (!plan) return null;

  const add = async () => {
    const most = (keymap?.maxLayerNameLength || 17) - 1;
    const index = await editor.addReadyLayers(
      `adding ${wanted.length} layers`,
      wanted.map(({ purpose }) => purpose.name.slice(0, most)),
      (added) => {
        const ids = new Map(
          wanted.map((part, at) => [parts.indexOf(part), added[at]]),
        );
        const changes = plan.openersFor(ids, (at) => layers[at]?.id);
        wanted.forEach(({ keys }, at) => {
          changes.set(
            added[at],
            new Map([...keys, ...(changes.get(added[at]) ?? [])]),
          );
        });
        return changes;
      },
    );
    if (index === undefined) return;
    setAdding(undefined);
    chooseLayer(index);
    const [first] = wanted;
    setSaid(
      `${wanted.length} new layers. Hold ${first.opener?.name} for ${first.purpose.name}.`,
    );
  };

  const isTooMany = room > 0 && wanted.length > room;
  return (
    <div className="new-layer">
      <p>
        One layer for each job, opened with a thumb, its keys under the other
        hand. Whatever you tap today stays as it is.
      </p>
      <div className="parts" role="group" aria-label="The layers">
        {parts.map((part) => {
          const { existing, hand, isFar, opener, purpose } = part;
          const isOn = isMissing(part);
          const isOut = without.has(purpose.id);
          return (
            <button
              key={purpose.id}
              type="button"
              role="checkbox"
              aria-checked={isOn}
              disabled={existing !== undefined || (!isOut && !opener)}
              onPointerEnter={() => setSeen(purpose.id)}
              onFocus={() => setSeen(purpose.id)}
              onClick={() => {
                const next = new Set(without);
                if (isOut) next.delete(purpose.id);
                else next.add(purpose.id);
                setWithout(next);
                setSeen(purpose.id);
              }}
            >
              <i aria-hidden="true">
                {(isOn || existing !== undefined) && (
                  <Check size={14} strokeWidth={2.5} />
                )}
              </i>
              <span>
                <b>{purpose.title}</b>
                <small>
                  {existing !== undefined
                    ? `You have this on ${layerName(layers, layers[existing].id)}`
                    : isOut
                      ? isFar
                        ? "You have keys for them"
                        : "Left out"
                      : opener
                        ? `Hold ${opener.name}${hand ? `, keys on the ${hand}` : ""}`
                        : "No key is left that could open it"}
                </small>
              </span>
            </button>
          );
        })}
      </div>
      {room === 0 ? (
        <>
          <p className="room-note">
            This firmware has no room for new layers. Build one with room once,
            then all of this works with Save.
          </p>
          <Button
            kind="fill"
            size="m"
            className="go"
            disabled={wanted.length === 0}
            onClick={() => {
              setOwn({ ...own, spare: Math.max(4, wanted.length) });
              setAdding(undefined);
              studio.setRoom("firmware");
              setSaid("Room for new layers comes with your next firmware.");
            }}
          >
            Make room for {Math.max(4, wanted.length)} layers
          </Button>
        </>
      ) : (
        <>
          {isTooMany && (
            <p className="room-note">
              This firmware has room for {room}. Leave out{" "}
              {wanted.length - room} of them.
            </p>
          )}
          <Button
            kind="fill"
            size="m"
            className="go"
            disabled={editor.isBusy || wanted.length === 0 || isTooMany}
            onClick={() => void add()}
          >
            {wanted.length === 1
              ? "Add this layer"
              : `Add ${wanted.length} layers`}
          </Button>
        </>
      )}
    </div>
  );
}
