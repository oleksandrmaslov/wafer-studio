// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ArrowLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { Hold } from "../model/intent";
import type { StudioModel } from "../useStudio";
import { Few } from "../workshop/fields";
import { HoldRules } from "../workshop/forms";
import { Gesture } from "../workshop/gestures";
import type { OnPickKeys } from "../workshop/KeysField";
import { newRecipe, type Target } from "../workshop/model";
import { stateOf } from "../workshop/store";
import {
  isAlike,
  isFor,
  isSpot,
  isTuning,
  nameFor,
  sayHold,
  tune,
  type Spot,
  type Tuning,
} from "../workshop/tuning";
import type { TuningModel } from "../workshop/useTuning";
import "../workshop/workshop.css";
import { Button } from "./kit";

type Scope = Target["kind"];

/** The way in, and the one number that everybody knows. */
export function TuningRow({
  tuning,
  onOpen,
}: {
  tuning: TuningModel;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="tuning-row" onClick={onOpen}>
      <Gesture kind="timing" />
      <span>Fine tuning</span>
      <span>{tuning.rules.termMs} ms</span>
      <ChevronRight size={18} aria-hidden="true" />
    </button>
  );
}

const count = (
  studio: StudioModel,
  test: (spot: Spot, hold: Hold) => boolean,
) =>
  studio.layers.reduce(
    (sum, { bindings, id: layerId }, index) =>
      sum +
      bindings.filter((_, key) => {
        const intent = studio.reading.intents[index]?.[key];
        return (
          intent?.kind === "hold-tap" && test({ key, layerId }, intent.hold)
        );
      }).length,
    0,
  );

/** The same rules as in the Firmware tab, for a hold that is on a key already. */
export function TuningPage({
  studio,
  tuning,
  onBack,
  onPickKeys,
}: {
  studio: StudioModel;
  tuning: TuningModel;
  onBack: () => void;
  onPickKeys: OnPickKeys;
}) {
  const { change, hands, hold, now, recipes, same, spots, taps, words } =
    tuning;
  const [wanted, setWanted] = useState<Scope>();
  const scope = wanted ?? now?.on.kind ?? "keys";
  const target: Target =
    scope === "all"
      ? { kind: "all" }
      : scope === "hold"
        ? { kind: "hold", hold }
        : { kind: "keys", keys: spots };

  // One that is there for exactly these is changed, everybody else gets their own.
  const mine =
    scope === now?.on.kind &&
    (now.on.kind !== "keys" ||
      (now.on.keys.length === spots.length &&
        now.on.keys.every((key) => spots.some((spot) => isSpot(spot, key)))))
      ? now
      : recipes.find(
          (recipe): recipe is Tuning =>
            isTuning(recipe) &&
            scope !== "keys" &&
            recipe.on.kind === scope &&
            (recipe.hold.kind === "layer") === (hold.kind === "layer") &&
            isFor(recipe.on, spots[0], hold),
        );
  const [id] = useState(() => newRecipe("hold-tap", studio.shape, []).id);
  const {
    flavor,
    idleMs,
    isEager,
    onRelease,
    others,
    quickTapMs,
    retroTap,
    termMs,
  } = mine ?? tuning.rules;
  const isLayer = hold.kind === "layer";
  const shown: Tuning = mine ?? {
    id: `${id}-${scope}`,
    name: nameFor(target, isLayer, taps, studio.context),
    kind: "hold-tap",
    hold: { kind: isLayer ? "layer" : "key" },
    tap: { kind: "key" },
    flavor,
    termMs,
    quickTapMs,
    idleMs,
    others,
    onRelease,
    retroTap,
    isEager,
    hands,
    on: target,
  };

  const scopes: { id: Scope; label: string; keys: number }[] = [
    {
      id: "keys",
      label: spots.length === 1 ? "This key" : `These ${spots.length} keys`,
      keys: spots.length,
    },
    ...(same
      ? [
          {
            id: "hold" as const,
            label: `Every ${sayHold(hold, studio.context)}`,
            keys: count(studio, (_, other) => isAlike(hold, other)),
          },
        ]
      : []),
    {
      id: "all",
      label: isLayer ? "Every layer" : "Every modifier",
      keys: count(studio, (_, other) => other.kind === hold.kind),
    },
  ];
  const useful = scopes.filter(
    ({ id: own, keys }, index) =>
      index === 0 || own === scope || keys > scopes[index - 1].keys,
  );
  const state = mine && stateOf(mine, words);

  return (
    <div className="w-shop tuning">
      <header className="w-head">
        <Button
          square
          aria-label="Back to the hold"
          title="Back"
          onClick={onBack}
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Button>
        <span>
          <b>Fine tuning</b>
        </span>
      </header>
      <div className="scroll w-form">
        {useful.length > 1 && (
          <Few
            label="For whom"
            options={useful}
            value={scope}
            onChange={setWanted}
          />
        )}
        <div className="w-care" role="status">
          {mine ? (
            <>
              <span>
                {state === "there"
                  ? `${mine.name} is on your keyboard.`
                  : `${mine.name} is a new behavior. It works after your next firmware.`}
              </span>
              {state !== "there" && (
                <div>
                  <Button
                    kind="tinted"
                    onClick={() => {
                      studio.goTo("ready");
                      studio.setRoom("firmware");
                    }}
                  >
                    Next firmware
                  </Button>
                  <Button
                    kind="ghost"
                    onClick={() => {
                      setWanted(scope);
                      change((before) =>
                        before.filter((recipe) => recipe.id !== mine.id),
                      );
                    }}
                  >
                    Remove it
                  </Button>
                </div>
              )}
            </>
          ) : (
            <span>
              A change here makes a new behavior. It works after your next
              firmware.
              {tuning.isGuess &&
                " Your keyboard does not tell its timing, these are the numbers ZMK starts with."}
            </span>
          )}
        </div>
        <HoldRules
          recipe={shown}
          words={words}
          onPickKeys={onPickKeys}
          onChange={(part) => {
            setWanted(scope);
            change((before) =>
              tune(before, { ...shown, ...part } as Tuning, spots, hold),
            );
          }}
        />
      </div>
    </div>
  );
}
