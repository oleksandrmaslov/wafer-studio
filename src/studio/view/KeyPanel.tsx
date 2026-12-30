// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  Ban,
  Bluetooth,
  Keyboard,
  Layers2,
  Lightbulb,
  Mouse,
  Power,
  Shapes,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import { isModifierUsage, kb, legendForUsage } from "../model/computer";
import {
  holdOf,
  sameHold,
  tapOf,
  withHold,
  type Hold,
  type Intent,
  type PressMode,
} from "../model/intent";
import { bindingText } from "../model/keymapFile";
import { readable, viewBinding, viewIntent } from "../model/view";
import {
  familiesOf,
  familyOf,
  wayOf,
  type FamilyId,
  type Way,
} from "../model/ways";
import type { StudioModel } from "../useStudio";
import { Gesture } from "../workshop/gestures";
import type { OnPickKeys } from "../workshop/KeysField";
import { useTuning, type TuningModel } from "../workshop/useTuning";
import { keyActions } from "./actions";
import { withArrows } from "./arrows";
import { Button } from "./kit";
import { KeyPicker } from "./KeyPicker";
import { Cap, Tools } from "./parts";
import { Pill } from "./Pill";
import { TuningPage, TuningRow } from "./Tuning";
import { CodeLines, FamilyValues, LayerTiles } from "./Values";
import { sayHalves } from "./words";

const NOTHING: Intent = { kind: "none" };

const ICONS: Record<FamilyId, LucideIcon> = {
  type: Keyboard,
  layer: Layers2,
  mouse: Mouse,
  connect: Bluetooth,
  light: Lightbulb,
  system: Power,
  yours: Shapes,
};

const keepFocus = (event: { preventDefault: () => void }) =>
  event.preventDefault();

function differs(
  positions: ReadonlySet<number>,
  read: (position: number) => unknown,
): boolean {
  return new Set([...positions].map(read)).size > 1;
}

/**
 * Everything about the chosen key, in the order ZMK thinks: what kind of thing
 * it does, how it does it, and with which value.
 */
export function KeyPanel({
  studio,
  onPickKeys,
}: {
  studio: StudioModel;
  onPickKeys: OnPickKeys;
}) {
  const {
    apply,
    at,
    catalog,
    context,
    intentAt,
    listening,
    onDragKey,
    primary,
    primaryIntent = NOTHING,
    selected,
    setListening,
    setTap,
    setTarget,
    target,
  } = studio;
  const families = useMemo(() => familiesOf(catalog), [catalog]);
  const mixed = differs(selected, (position) =>
    JSON.stringify(intentAt(position)),
  );
  const intent = mixed ? NOTHING : primaryIntent;

  // What is open is what the key does, until you go and look at something else.
  // Any change of the key, also an undo, brings you back to it.
  const spot = `${at}:${primary}`;
  const here = `${spot}:${JSON.stringify(intent)}`;
  const [gone, setGone] = useState<{
    here: string;
    family?: FamilyId;
    way?: string;
  }>({ here });
  const open = gone.here === here ? gone : { here };
  const familyId = open.family ?? familyOf(intent, families);
  const family = families.find(({ id }) => id === familyId) ?? families[0];
  const natural =
    familyOf(intent, families) === family.id
      ? wayOf(intent) ??
        family.ways.find(
          ({ behaviorId }) =>
            intent.kind === "action" && behaviorId === intent.behaviorId,
        )?.id
      : undefined;
  const wayId = open.way ?? natural ?? family.ways[0]?.id;
  const way = family.ways.find(({ id }) => id === wayId);
  const main = family.ways.filter(({ kind }) => kind !== "single");
  const singles = family.ways.filter(({ kind }) => kind === "single");

  const goFamily = (id: FamilyId) => {
    setGone({ here, family: id });
    setListening(undefined);
  };

  /** Keeps what fits: the letter stays when only the way of pressing changes. */
  const goWay = (next: Way) => {
    setListening(undefined);
    if (next.kind === "hold-tap") {
      setGone({ here, family: "type", way: next.id });
      setTarget("hold");
      return;
    }
    setGone({ here, family: family.id, way: next.id });
    if (next.kind === "single" && next.behaviorId !== undefined) {
      const { behaviorId } = next;
      apply("changing a key", selected, () => ({
        kind: "action",
        behaviorId,
        param1: 0,
        param2: 0,
      }));
    } else if (next.kind === "press") {
      setTarget("tap");
      if (tapOf(intent) !== undefined && next.id !== natural) {
        apply("changing how a key works", selected, (before) => {
          const usage = tapOf(before);
          return usage === undefined
            ? before
            : { kind: "press", usage, mode: next.mode as PressMode };
        });
      }
    } else if (next.kind === "layer") {
      const hold = holdOf(intent);
      const layerId =
        intent.kind === "layer"
          ? intent.layerId
          : hold?.kind === "layer"
            ? hold.layerId
            : undefined;
      if (layerId !== undefined && next.id !== natural) {
        apply("changing how a layer opens", selected, () => ({
          kind: "layer",
          layerId,
          mode: next.mode as "hold",
        }));
      }
    }
  };

  const choose = (usage: number) => {
    if (way?.kind === "press" && way.mode !== "normal") {
      apply("changing a key", selected, () => ({
        kind: "press",
        usage,
        mode: way.mode as PressMode,
      }));
    } else setTap(usage);
  };

  const listens = listening !== undefined;
  const listen = () => setListening(listens ? undefined : "one");

  const tuning = useTuning(studio);
  // Stays open from key to key, to go through a whole row.
  const [isTuning, setTuning] = useState(false);
  if (tuning && isTuning) {
    return (
      <>
        <KeyHead studio={studio} mixed={mixed} />
        <TuningPage
          key={JSON.stringify(tuning.spots)}
          studio={studio}
          tuning={tuning}
          onBack={() => {
            setTuning(false);
            // Where it was opened, also after a look at another key.
            setGone({ here, family: "type", way: "hold-tap" });
            setTarget("hold");
          }}
          onPickKeys={onPickKeys}
        />
      </>
    );
  }

  return (
    <>
      <KeyHead studio={studio} mixed={mixed} />

      <div
        className="families has-pill"
        role="tablist"
        aria-label="What the key does"
        onKeyDown={withArrows}
      >
        <Pill chosen="[aria-selected=true]" now={family.id} />
        {families.map(({ id, label, title, need }) => {
          const Icon = ICONS[id];
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === family.id}
              tabIndex={id === family.id ? 0 : -1}
              data-empty={need ? "" : undefined}
              title={title}
              onMouseDown={keepFocus}
              onClick={() => goFamily(id)}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {main.length > 0 && (
        <div
          className="ways has-pill"
          data-five={family.id === "layer" ? "" : undefined}
          role="radiogroup"
          aria-label="How it works"
          onKeyDown={withArrows}
        >
          <Pill chosen="[aria-checked=true]" now={`${family.id} ${wayId}`} />
          {main.map((entry) => (
            <WayButton
              key={entry.id}
              way={entry}
              isOn={entry.id === wayId}
              onUse={() => goWay(entry)}
            />
          ))}
          {singles.length > 0 && (
            <div className="singles">
              {singles.map((entry) => (
                <WayButton
                  key={entry.id}
                  way={entry}
                  isOn={entry.id === wayId}
                  onUse={() => goWay(entry)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {family.id === "type" ? (
        way?.kind === "single" ? (
          <div className="scroll">
            <WayText way={way} />
          </div>
        ) : (
          <>
            {way?.kind === "hold-tap" && <Halves studio={studio} />}
            {way?.kind === "hold-tap" && target === "hold" ? (
              <HoldPicker
                studio={studio}
                intent={intent}
                tuning={tuning}
                onTune={() => setTuning(true)}
              />
            ) : (
              <KeyPicker
                computer={context.computer}
                usage={tapOf(intent)}
                anchor={spot}
                listens={listens}
                onListen={listen}
                onUse={choose}
                onCarry={onDragKey}
              />
            )}
          </>
        )
      ) : family.id === "layer" ? (
        <div className="scroll">
          <section>
            <LayerTiles
              studio={studio}
              withBase={way?.mode === "switch"}
              chosen={intent.kind === "layer" ? intent.layerId : undefined}
              onUse={(layerId) =>
                apply("changing a key", selected, () => ({
                  kind: "layer",
                  layerId,
                  mode: (way?.mode ?? "hold") as "hold",
                }))
              }
            />
          </section>
        </div>
      ) : (
        <FamilyValues
          key={`${spot} ${family.id}`}
          studio={studio}
          family={family}
          intent={intent}
        />
      )}
      <Tools label="More for this key" items={keyActions(studio)} />
    </>
  );
}

/** What the key is right now, the way a person says it and the way ZMK writes it. */
function KeyHead({ studio, mixed }: { studio: StudioModel; mixed: boolean }) {
  const {
    at,
    catalog,
    context,
    editor,
    goTo,
    intentAt,
    layers,
    primary = 0,
    selected,
  } = studio;
  const layer = layers[at];
  const binding = layer?.bindings[primary];
  if (!layer || !binding) return null;
  const many = selected.size > 1;
  const view = viewIntent(intentAt(primary), context);
  const before = editor.changed.get(layer.id)?.has(primary)
    ? editor.before(layer.id)?.[primary]
    : undefined;
  return (
    <header className="head">
      <Cap view={view} large />
      <div>
        <b>{many ? `${selected.size} keys` : view.title}</b>
        {!many && (
          <span>
            {catalog.behaviors[binding.behaviorId] ? (
              <code>{bindingText(binding, catalog, layers)}</code>
            ) : (
              "Not in this firmware"
            )}
          </span>
        )}
      </div>
      {before && !many && !mixed && (
        <Button
          square
          aria-label="Put it back"
          title={`Not saved yet. Put ${viewBinding(before, context).title} back`}
          onClick={() =>
            editor.write(
              "putting one key back",
              new Map([[layer.id, new Map([[primary, before]])]]),
            )
          }
        >
          <Undo2 size={18} aria-hidden="true" />
        </Button>
      )}
      <Button
        square
        aria-label="Close"
        title="Done with this key"
        onClick={() => goTo("ready")}
      >
        <X size={18} aria-hidden="true" />
      </Button>
    </header>
  );
}

function WayButton({
  way,
  isOn,
  onUse,
}: {
  way: Way;
  isOn: boolean;
  onUse: () => void;
}) {
  const missing = way.behaviorId === undefined;
  return (
    <button
      type="button"
      role="radio"
      className="way"
      aria-checked={isOn}
      tabIndex={isOn ? 0 : -1}
      disabled={missing}
      title={
        missing
          ? `This firmware was built without ${way.ref}`
          : `${way.text} ${way.ref}`
      }
      onMouseDown={keepFocus}
      onClick={onUse}
    >
      <Gesture kind={way.gesture} />
      <span>{way.label}</span>
    </button>
  );
}

function WayText({ way }: { way: Way }) {
  return (
    <section className="way-text">
      <p>{way.text}</p>
      <CodeLines lines={[]} />
    </section>
  );
}

function Halves({ studio }: { studio: StudioModel }) {
  const {
    context,
    primaryIntent = NOTHING,
    setListening,
    setTarget,
    target,
  } = studio;
  const says = sayHalves(primaryIntent, context);
  return (
    <div className="halves has-pill" role="group" aria-label="Tap and hold">
      <Pill chosen="[aria-pressed=true]" now={target} />
      {(["tap", "hold"] as const).map((half) => (
        <button
          key={half}
          type="button"
          aria-pressed={target === half}
          onMouseDown={keepFocus}
          onClick={() => {
            setTarget(half);
            setListening(undefined);
          }}
        >
          <span>{half === "tap" ? "Tap" : "Hold"}</span>
          <b data-empty={says[half].value ? undefined : ""}>
            {says[half].value ?? "Choose one"}
          </b>
        </button>
      ))}
    </div>
  );
}

const HANDS = [
  { title: "Left hand", ids: [0xe1, 0xe0, 0xe2, 0xe3] },
  { title: "Right hand", ids: [0xe5, 0xe4, 0xe6, 0xe7] },
];

function HoldPicker({
  studio,
  intent,
  tuning,
  onTune,
}: {
  studio: StudioModel;
  intent: Intent;
  tuning?: TuningModel;
  onTune: () => void;
}) {
  const { apply, catalog, computer, context, layers, selected } = studio;
  const hold = holdOf(intent);
  const tap = tapOf(intent);
  const flavours =
    intent.kind === "hold-tap"
      ? intent.hold.kind === "layer"
        ? catalog.layerTaps
        : catalog.modTaps
      : [];
  const choose = (next: Hold) =>
    apply("changing a hold", selected, (before) => withHold(before, next));
  const canHold = catalog.modTaps.length > 0;
  const blocked = tap !== undefined && isModifierUsage(tap);

  return (
    <div className="scroll">
      {tuning && <TuningRow tuning={tuning} onOpen={onTune} />}
      <Pill
        chosen=".tile[aria-pressed=true]"
        now={JSON.stringify(hold ?? null)}
        accent
      />
      {blocked && (
        <p className="none">
          {`${legendForUsage(tap, computer).name} cannot have a second hold. Choose another tap first.`}
        </p>
      )}
      {intent.kind === "hold-tap" && (
        <Button
          kind="tinted"
          className="no-hold"
          onMouseDown={keepFocus}
          onClick={() =>
            apply("changing a hold", selected, (before) =>
              withHold(before, undefined),
            )
          }
        >
          <Ban size={16} aria-hidden="true" />
          No hold
        </Button>
      )}
      <section className="hands">
        {HANDS.map(({ title, ids }) => (
          <div key={title}>
            <h3>{title}</h3>
            {ids.map((id) => {
              const next: Hold = { kind: "modifier", usage: kb(id) };
              const { name, text, char } = legendForUsage(kb(id), computer);
              return (
                <button
                  key={id}
                  type="button"
                  className="tile"
                  data-wide=""
                  aria-pressed={sameHold(hold, next)}
                  aria-label={name}
                  title={name}
                  disabled={!canHold || blocked}
                  onMouseDown={keepFocus}
                  onClick={() => choose(next)}
                >
                  <span>{char ? name.replace("Right ", "") : text}</span>
                  {char && <small>{text}</small>}
                </button>
              );
            })}
          </div>
        ))}
      </section>
      {layers.length > 1 && catalog.layerTaps.length > 0 && !blocked && (
        <section>
          <h3>Layer</h3>
          <LayerTiles
            studio={studio}
            chosen={hold?.kind === "layer" ? hold.layerId : undefined}
            onUse={(layerId) => choose({ kind: "layer", layerId })}
          />
        </section>
      )}
      {flavours.length > 1 && intent.kind === "hold-tap" && (
        <section>
          <h3>Kind of hold</h3>
          <div className="choice">
            {flavours.map((id) => (
              <button
                key={id}
                type="button"
                aria-checked={intent.behaviorId === id}
                role="radio"
                onMouseDown={keepFocus}
                onClick={() =>
                  apply("changing a hold", selected, (before) =>
                    before.kind === "hold-tap"
                      ? { ...before, behaviorId: id }
                      : before,
                  )
                }
              >
                {readable(context.catalog.behaviors[id].displayName)}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
