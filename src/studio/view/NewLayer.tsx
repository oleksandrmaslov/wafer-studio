// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ArrowLeft } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BoardPicture } from "../../boards/BoardPicture";
import { NOT_YET } from "../assistant/proposal";
import { writeIntent } from "../model/intent";
import { handsOf, holdFor, openersFor } from "../model/openers";
import { sayLayer, type Hand, type Purpose } from "../model/purposes";
import { resolve } from "../model/reach";
import { layerName } from "../model/view";
import type { StudioModel } from "../useStudio";
import { Choice } from "./Choice";
import { CompleteSet, SetCard } from "./CompleteSet";
import type { OwnCode } from "../code/own";
import { Button } from "./kit";
import { SET, useOpenerContext, usePurposes } from "./layerPages";

const GROUPS: readonly { id: Purpose["group"]; title: string }[] = [
  { id: "keys", title: "Keys that are far away" },
  { id: "computer", title: "Your computer" },
  { id: "typing", title: "Another way to type" },
];

/** What a layer can be for. The picture shows the keys that it would use. */
export function Purposes({ studio }: { studio: StudioModel }) {
  const { editor, setAdding, setPreview } = studio;
  const purposes = usePurposes(studio);
  const pictures = useMemo(
    () =>
      new Map(
        purposes.map(({ blocked, build, choices, id, later }) => {
          const choice = choices[0]?.id ?? "";
          return [
            id,
            new Set(
              blocked
                ? []
                : [...build(choice).keys(), ...(later?.(choice).keys() ?? [])],
            ),
          ];
        }),
      ),
    [purposes],
  );
  const keys = editor.layout?.keys;
  if (!keys) return null;
  const fits = purposes.some(
    ({ blocked, group }) => group === "keys" && !blocked,
  );
  const offered = purposes.filter(({ blocked }) => fits || !blocked);
  const groups = GROUPS.filter(({ id }) =>
    offered.some(({ group }) => group === id),
  );
  return (
    <div onPointerLeave={() => setPreview(undefined)}>
      {fits ? (
        <SetCard studio={studio} purposes={purposes} />
      ) : (
        <p>
          Studio can’t tell which keys are under your fingers on this keyboard,
          so ready-made layers do not fit.
        </p>
      )}
      {groups.map((group) => (
        <div key={group.id} role="group" aria-label={group.title}>
          <h4 className="of">{group.title}</h4>
          <div className="purposes">
            {offered
              .filter((purpose) => purpose.group === group.id)
              .map(({ blocked, build, choices, id, name, title }) => (
                <button
                  key={id}
                  type="button"
                  title={blocked}
                  disabled={Boolean(blocked)}
                  onClick={() => setAdding(id)}
                  onPointerEnter={(event) => {
                    if (event.pointerType !== "mouse" || blocked) return;
                    setPreview({
                      label: title,
                      newLayer: name || title,
                      changes: new Map([
                        [NOT_YET, build(choices[0]?.id ?? "")],
                      ]),
                    });
                  }}
                >
                  <BoardPicture keys={keys} marks={pictures.get(id)} />
                  <span>{title}</span>
                </button>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** "9 of 10": round, because more would only look exact. */
function sayShare(share: number): string {
  if (share >= 72 && share <= 78) return "3 of 4";
  if (share >= 23 && share <= 27) return "1 of 4";
  if (share >= 30 && share <= 36) return "1 of 3";
  return share < 20 ? "1 of 6" : `${Math.round(share / 10)} of 10`;
}

const NEW = "new";
const OTHER = "other";

/** One layer, from what it is for to the key that opens it. */
export function NewLayer({ studio }: { studio: StudioModel }) {
  const { adding, setAdding } = studio;
  const purposes = usePurposes(studio);
  const purpose = purposes.find(({ id }) => id === adding);
  const isSet = adding === SET;
  return (
    <>
      <header className="head has-back">
        <Button
          square
          aria-label="Back"
          title="Back"
          onClick={() => setAdding(purpose || isSet ? "" : undefined)}
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Button>
        <div>
          <b>
            {isSet ? "A complete set" : purpose ? purpose.title : "New layer"}
          </b>
          <span>
            {isSet
              ? "Several new layers"
              : purpose
                ? "New layer"
                : "What do you need it for?"}
          </span>
        </div>
      </header>
      <div className="scroll">
        {isSet ? (
          <CompleteSet studio={studio} purposes={purposes} />
        ) : purpose ? (
          <Details key={purpose.id} studio={studio} purpose={purpose} />
        ) : (
          <section>
            <Purposes studio={studio} />
          </section>
        )}
      </div>
    </>
  );
}

function Details({
  studio,
  purpose,
}: {
  studio: StudioModel;
  purpose: Purpose;
}) {
  const {
    catalog,
    chooseLayer,
    editor,
    keymap,
    layers,
    own,
    reachOf,
    reading,
    setAdding,
    setOwn,
    setPlacing,
    setPreview,
    setSaid,
  } = studio;
  const { layout } = editor;
  const { build, choices, later, opens, title } = purpose;
  const isFull = keymap?.availableLayers === 0;
  // An empty layer and one that is a copy of yours make no sense on another one.
  const canShare = purpose.group !== "typing";

  /** The layers that somebody can get to, the emptiest first. */
  const others = useMemo(
    () =>
      layers
        .map(({ id }, index) => ({
          index,
          name: layerName(layers, id),
          used: (reading.intents[index] ?? []).filter(
            ({ kind }) => kind !== "through" && kind !== "none",
          ).length,
        }))
        .filter(({ index }) => index > 0)
        .sort((left, right) => left.used - right.used),
    [layers, reading],
  );
  const context = useOpenerContext(studio);
  const openers = useMemo(
    () => (context ? openersFor(context, opens) : []),
    [context, opens],
  );

  const [choice, setChoice] = useState(choices[0]?.id ?? "");
  const [where, setWhere] = useState(
    isFull && canShare && others.length > 0 ? String(others[0].index) : NEW,
  );
  const [opener, setOpener] = useState(openers[0]?.id ?? OTHER);
  /** Undefined: under the hand that does not hold the key. */
  const [picked, setPicked] = useState<Hand>();
  const isNew = where === NEW;
  const chosen = isNew ? openers.find(({ id }) => id === opener) : undefined;
  const wayIn = isNew ? undefined : reading.paths[Number(where)]?.[0];
  const holding =
    chosen?.hand ??
    (wayIn && layout ? handsOf(layout, reading)(wayIn.position).hand : "left");
  const hand = picked ?? (holding === "left" ? "right" : "left");
  /** Keys that have to stay free, or there would be no way in or out. */
  const ways = useMemo(
    () => new Set(chosen?.keys.map(({ position }) => position)),
    [chosen],
  );
  const keys = useMemo(
    () =>
      new Map(
        [...build(choice, hand)].filter(([position]) => !ways.has(position)),
      ),
    [build, choice, hand, ways],
  );
  /** What only a new firmware can do. The board shows it as well. */
  const soon = useMemo(
    () =>
      [...(later?.(choice) ?? [])].filter(([position]) => !ways.has(position)),
    [choice, later, ways],
  );
  const laterOn = (layerId: number): OwnCode => ({
    ...own,
    later: [
      ...own.later.filter(
        (entry) =>
          entry.layerId !== layerId ||
          !(keys.has(entry.key) || soon.some(([key]) => key === entry.key)),
      ),
      ...soon.map(([key, text]) => ({ layerId, key, text })),
    ],
    conf:
      soon.length > 0 && !/^\s*CONFIG_ZMK_POINTING=y/m.test(own.conf)
        ? [own.conf.trimEnd(), "CONFIG_ZMK_POINTING=y"]
            .filter(Boolean)
            .join("\n")
        : own.conf,
  });

  useEffect(() => {
    if (isNew) {
      setPreview({
        label: title,
        newLayer: purpose.name || title,
        changes: new Map([[NOT_YET, keys]]),
        via: chosen?.keys.map(({ position }) => position),
        own: soon.length > 0 ? laterOn(NOT_YET) : undefined,
      });
      return () => setPreview(undefined);
    }
    const { id } = layers[Number(where)];
    chooseLayer(Number(where));
    setPreview({
      label: title,
      changes: new Map([[id, keys]]),
      own: soon.length > 0 ? laterOn(id) : undefined,
    });
    return () => setPreview(undefined);
    // Only what is chosen here. The board itself does not change meanwhile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen, isNew, keys, soon, where]);

  const place = (layerId: number) =>
    setPlacing({
      label: purpose.name || title,
      note:
        opens === "toggle"
          ? "Press it to switch the layer on, and again to switch it off."
          : "Hold it and the layer opens. A tap stays what it is.",
      once: true,
      make: (intent) =>
        opens === "toggle"
          ? { kind: "layer", layerId, mode: "toggle" }
          : holdFor(layerId, intent),
    });

  const add = async () => {
    const name = (purpose.name || `Layer ${layers.length + 1}`).slice(
      0,
      (keymap?.maxLayerNameLength || 17) - 1,
    );
    let added = 0;
    const index = await editor.addReadyLayers(
      `adding ${title}`,
      [name],
      ([layerId]) => {
        added = layerId;
        const changes = new Map([[layerId, new Map(keys)]]);
        for (const { layerIndex, position } of chosen?.keys ?? []) {
          // What a tap does there now stays, also where it only shines through.
          const intent = resolve(reading, layerIndex, position).intent;
          const key =
            chosen && writeIntent(chosen.make(layerId, intent), catalog);
          if (!key) continue;
          const on = layers[layerIndex].id;
          changes.set(on, (changes.get(on) ?? new Map()).set(position, key));
        }
        return changes;
      },
      // What stays on is a first layer of its own. Everything that is held goes on
      // top of it, or its letters would cover the arrows.
      opens === "toggle" ? 1 : undefined,
    );
    if (index === undefined) return;
    if (soon.length > 0) setOwn(laterOn(added));
    setAdding(undefined);
    if (chosen) {
      chooseLayer(index);
      setSaid(
        soon.length > 0
          ? `${name} is there. Moving and scrolling come with your next firmware.`
          : `${name} is there. ${opens === "toggle" ? "It goes on and off with" : "Hold"} ${chosen.name}${opens === "toggle" ? "." : " to open it."}`,
      );
    } else {
      chooseLayer(0);
      place(added);
    }
  };

  const put = () => {
    const { id } = layers[Number(where)];
    editor.write(title, new Map([[id, keys]]));
    if (soon.length > 0) setOwn(laterOn(id));
    setAdding(undefined);
  };

  const makeRoom = () => {
    setOwn({ ...own, spare: 4 });
    setAdding(undefined);
    studio.setRoom("firmware");
    setSaid("Room for four more layers comes with your next firmware.");
  };

  return (
    <div className="new-layer">
      <p>
        {purpose.why}
        {purpose.share && (
          <small>On {sayShare(purpose.share)} published keymaps.</small>
        )}
      </p>
      {choices.length > 0 && (
        <section>
          <h3>{purpose.question}</h3>
          <Choice
            label={purpose.question ?? title}
            options={choices}
            value={choice}
            onChange={setChoice}
          />
        </section>
      )}
      {canShare && others.length > 0 && (
        <section>
          <h3>Where should it go?</h3>
          <div className="places" role="radiogroup" aria-label="Where">
            <button
              type="button"
              role="radio"
              aria-checked={isNew}
              disabled={isFull}
              onClick={() => setWhere(NEW)}
            >
              <span>A new layer</span>
              <small>
                {isFull
                  ? "This firmware has no room for one"
                  : "Nothing changes on the others"}
              </small>
            </button>
            {others.map(({ index, name }) => (
              <button
                key={index}
                type="button"
                role="radio"
                aria-checked={where === String(index)}
                onClick={() => setWhere(String(index))}
              >
                <span>{name}</span>
                <small>
                  {sayLayer(reading.intents[index] ?? [], catalog)}.{" "}
                  {reachOf(index)}
                </small>
              </button>
            ))}
          </div>
        </section>
      )}
      {isFull && (
        <p className="room-note">
          {canShare
            ? "New layers need room that this firmware does not have."
            : "This needs a layer of its own, and this firmware has no room for one."}{" "}
          <button type="button" className="link" onClick={makeRoom}>
            Make room with the next firmware
          </button>
        </p>
      )}
      {isNew && !isFull && (
        <section>
          <h3>
            {opens === "toggle"
              ? "Which key switches it on and off?"
              : "Which key opens it, while you hold it?"}
          </h3>
          <Choice
            label="The key that opens it"
            options={[
              ...openers.map(({ id, keys: { length }, name }) => ({
                id,
                label: name,
                isWide: length > 1,
              })),
              { id: OTHER, label: "Another key" },
            ]}
            value={opener}
            onChange={setOpener}
          />
        </section>
      )}
      {purpose.hands && (
        <section>
          <h3>Under which hand?</h3>
          <Choice
            label="Under which hand"
            options={[
              { id: "left", label: "Left hand" },
              { id: "right", label: "Right hand" },
            ]}
            value={hand}
            onChange={setPicked}
          />
        </section>
      )}
      {soon.length > 0 && (
        <p className="room-note">
          ZMK does not let an app put moving and scrolling on a key. Studio
          writes them into your .keymap, so they come with your next firmware.
        </p>
      )}
      {(isNew ? !isFull : true) && (
        <Button
          kind="fill"
          size="m"
          className="go"
          disabled={editor.isBusy || (!isNew && keys.size + soon.length === 0)}
          onClick={() => (isNew ? void add() : put())}
        >
          {!isNew
            ? `Put ${keys.size + soon.length} keys on ${layerName(layers, layers[Number(where)].id)}`
            : chosen
              ? "Add the layer"
              : "Add it and choose the key"}
        </Button>
      )}
    </div>
  );
}
