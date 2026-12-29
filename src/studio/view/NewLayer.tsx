// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ArrowLeft } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BoardPicture } from "../../boards/BoardPicture";
import { NOT_YET } from "../assistant/proposal";
import { withHold, writeIntent } from "../model/intent";
import {
  layerPurposes,
  openersFor,
  sayLayer,
  type Purpose,
} from "../model/purposes";
import { layerName } from "../model/view";
import type { StudioModel } from "../useStudio";
import { Choice } from "./Choice";
import { Button } from "./kit";

const usePurposes = ({
  catalog,
  computer,
  editor: { layout },
  keymap,
  profiles,
  reading,
}: StudioModel): Purpose[] =>
  useMemo(
    () =>
      keymap && layout
        ? layerPurposes({
            catalog,
            computer,
            keymap,
            layout,
            profiles,
            reading,
          })
        : [],
    [catalog, computer, keymap, layout, profiles, reading],
  );

/** What a layer can be for. The picture shows the keys that it would use. */
export function Purposes({ studio }: { studio: StudioModel }) {
  const { editor, setAdding, setPreview } = studio;
  const purposes = usePurposes(studio);
  const pictures = useMemo(
    () =>
      purposes.map(
        ({ blocked, build, choices }) =>
          new Set(blocked ? [] : build(choices[0]?.id ?? "").keys()),
      ),
    [purposes],
  );
  const keys = editor.layout?.keys;
  if (!keys) return null;
  return (
    <div
      className="purposes"
      onPointerLeave={() => setPreview(undefined)}
      role="group"
      aria-label="What the layer is for"
    >
      {purposes.map(({ blocked, build, choices, id, name, title }, index) => (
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
              changes: new Map([[NOT_YET, build(choices[0]?.id ?? "")]]),
            });
          }}
        >
          <BoardPicture keys={keys} marks={pictures[index]} />
          <span>{title}</span>
        </button>
      ))}
    </div>
  );
}

const NEW = "new";
const OTHER = "other";

/** One layer, from what it is for to the key that opens it. */
export function NewLayer({ studio }: { studio: StudioModel }) {
  const { adding, setAdding } = studio;
  const purpose = usePurposes(studio).find(({ id }) => id === adding);
  return (
    <>
      <header className="head has-back">
        <Button
          square
          aria-label="Back"
          title="Back"
          onClick={() => setAdding(purpose ? "" : undefined)}
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Button>
        <div>
          <b>{purpose ? purpose.title : "New layer"}</b>
          <span>{purpose ? "New layer" : "What do you need it for?"}</span>
        </div>
      </header>
      <div className="scroll">
        {purpose ? (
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
    computer,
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
  const { build, choices, opens, title } = purpose;
  const isFull = keymap?.availableLayers === 0;
  // An empty layer and one that is a copy of yours make no sense on another one.
  const canShare = !["empty", "gaming"].includes(purpose.id);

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
  const openers = useMemo(
    () => openersFor(reading, catalog, computer, opens),
    [catalog, computer, opens, reading],
  );

  const [choice, setChoice] = useState(choices[0]?.id ?? "");
  const [where, setWhere] = useState(
    isFull && canShare && others.length > 0 ? String(others[0].index) : NEW,
  );
  const [opener, setOpener] = useState(
    openers[0] ? String(openers[0].position) : OTHER,
  );
  const isNew = where === NEW;
  const chosen = openers.find(({ position }) => String(position) === opener);
  const keys = useMemo(() => build(choice), [build, choice]);

  useEffect(() => {
    if (isNew) {
      setPreview({
        label: title,
        newLayer: purpose.name || title,
        changes: new Map([[NOT_YET, keys]]),
        via: chosen?.position,
      });
      return () => setPreview(undefined);
    }
    const { id } = layers[Number(where)];
    chooseLayer(Number(where));
    setPreview({ label: title, changes: new Map([[id, keys]]) });
    return () => setPreview(undefined);
    // Only what is chosen here. The board itself does not change meanwhile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen?.position, isNew, keys, where]);

  const place = (layerId: number) =>
    setPlacing({
      label: purpose.name || title,
      note:
        opens === "toggle"
          ? "Press it to switch the layer on, and again to switch it off."
          : "Hold it and the layer opens. A tap stays what it is.",
      once: true,
      make: (intent) =>
        opens === "toggle" ||
        intent.kind === "none" ||
        intent.kind === "through"
          ? {
              kind: "layer",
              layerId,
              mode: opens === "toggle" ? "toggle" : "hold",
            }
          : withHold(intent, { kind: "layer", layerId }),
    });

  const add = async () => {
    const name = (purpose.name || `Layer ${layers.length + 1}`).slice(
      0,
      (keymap?.maxLayerNameLength || 17) - 1,
    );
    let added = 0;
    const index = await editor.addReadyLayer(
      `adding ${title}`,
      name,
      (layerId) => {
        added = layerId;
        const changes = new Map([[layerId, new Map(keys)]]);
        const key = chosen && writeIntent(chosen.make(layerId), catalog);
        if (chosen && key) {
          changes.set(layers[0].id, new Map([[chosen.position, key]]));
        }
        // Where it is switched on it has to be switched off again.
        if (chosen) changes.get(layerId)?.delete(chosen.position);
        return changes;
      },
    );
    if (index === undefined) return;
    setAdding(undefined);
    if (chosen) {
      chooseLayer(index);
      setSaid(
        `${name} is there. ${opens === "toggle" ? "Press" : "Hold"} ${chosen.name} to open it.`,
      );
    } else {
      chooseLayer(0);
      place(added);
    }
  };

  const put = () => {
    editor.write(title, new Map([[layers[Number(where)].id, keys]]));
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
      <p>{purpose.why}</p>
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
              ...openers.map(({ name, position }) => ({
                id: String(position),
                label: name,
              })),
              { id: OTHER, label: "Another key" },
            ]}
            value={opener}
            onChange={setOpener}
          />
        </section>
      )}
      {(isNew ? !isFull : true) && (
        <Button
          kind="fill"
          size="m"
          className="go"
          disabled={editor.isBusy || (!isNew && keys.size === 0)}
          onClick={() => (isNew ? void add() : put())}
        >
          {!isNew
            ? `Put ${keys.size} keys on ${layerName(layers, layers[Number(where)].id)}`
            : chosen
              ? "Add the layer"
              : "Add it and choose the key"}
        </Button>
      )}
    </div>
  );
}
