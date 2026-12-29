// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ArrowDown, ArrowUp, Plus, RotateCcw, RotateCw, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { legendForUsage } from "../model/computer";
import { layerName } from "../model/view";
import { Button } from "../view/kit";
import { Pill } from "../view/Pill";
import { DoingField } from "./DoingField";
import { Chips, Few, More, Ms, Part, Switch } from "./fields";
import { HoldPicture } from "./HoldPicture";
import { KeysField, type OnPickKeys } from "./KeysField";
import {
  FLAVOR_WORDS,
  FLAVORS,
  isHeldKey,
  MODS,
  newId,
  sayDoing,
  saysMods,
  type Combo,
  type Conditional,
  type Doing,
  type Encoder,
  type Half,
  type HoldTap,
  type Macro,
  type ModMorph,
  type Recipe,
  type Step,
  type StepKind,
  type Sticky,
  type TapDance,
  type Words,
} from "./model";

interface FormProps<T extends Recipe> {
  recipe: T;
  words: Words;
  /** Just made, so the first field is open. */
  isNew: boolean;
  onChange: (change: Partial<T>) => void;
  onPickKeys: OnPickKeys;
}

const toggled = <T,>(list: readonly T[], id: T): T[] =>
  list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id];

const layerOptions = ({ context: { layers } }: Words) =>
  layers.map(({ id }) => ({ id, label: layerName(layers, id) }));

export function Form(props: FormProps<Recipe>) {
  const { recipe, onChange } = props;
  const rest = { ...props, onChange: onChange as (change: object) => void };
  switch (recipe.kind) {
    case "macro":
      return <MacroForm {...rest} recipe={recipe} />;
    case "combo":
      return <ComboForm {...rest} recipe={recipe} />;
    case "tap-dance":
      return <TapDanceForm {...rest} recipe={recipe} />;
    case "mod-morph":
      return <ModMorphForm {...rest} recipe={recipe} />;
    case "hold-tap":
      return <HoldTapForm {...rest} recipe={recipe} />;
    case "conditional":
      return <ConditionalForm {...rest} recipe={recipe} />;
    case "encoder":
      return <EncoderForm {...rest} recipe={recipe} />;
    case "sticky":
      return <StickyForm {...rest} recipe={recipe} />;
  }
}

// ---- Two keys together --------------------------------------------------------

function ComboForm({
  recipe,
  words,
  isNew,
  onChange,
  onPickKeys,
}: FormProps<Combo>) {
  const { positions, doing, timeoutMs, layerIds, idleMs, slowRelease } = recipe;
  return (
    <>
      <Part title="Press these together" zmk="key-positions">
        <KeysField
          label="Pick the keys to press together"
          positions={positions}
          words={words}
          startsOpen={isNew}
          onChange={(next) => onChange({ positions: next })}
          onPickKeys={onPickKeys}
        />
      </Part>
      <Part title="Then it does" zmk="bindings">
        <DoingField
          label="What they do together"
          value={doing}
          words={words}
          self={recipe.id}
          onChange={(next) => onChange({ doing: next })}
        />
      </Part>
      <Part title="On these layers" zmk="layers">
        <div className="w-chips">
          <button
            type="button"
            className="chip"
            aria-pressed={layerIds.length === 0}
            onClick={() => onChange({ layerIds: [] })}
          >
            All
          </button>
          <Chips
            label="Layers"
            options={layerOptions(words)}
            chosen={layerIds}
            onToggle={(id) => onChange({ layerIds: toggled(layerIds, id) })}
          />
        </div>
      </Part>
      <More title="Fine tuning">
        <Ms
          label="Pressed within"
          zmk="timeout-ms"
          value={timeoutMs}
          min={10}
          max={200}
          onChange={(next) => onChange({ timeoutMs: next })}
        />
        <Switch
          label="Not while you type"
          zmk="require-prior-idle-ms"
          text="It needs a short rest before it."
          isOn={idleMs !== undefined}
          onChange={(isOn) => onChange({ idleMs: isOn ? 125 : undefined })}
        >
          <Ms
            label="Rest before it"
            value={idleMs ?? 125}
            max={500}
            onChange={(next) => onChange({ idleMs: next })}
          />
        </Switch>
        <Switch
          label="Ends when all keys are up"
          zmk="slow-release"
          text="Otherwise the first one ends it."
          isOn={slowRelease}
          onChange={(next) => onChange({ slowRelease: next })}
        />
      </More>
    </>
  );
}

// ---- A row of keys --------------------------------------------------------------

const STEP_WORDS: Readonly<Record<StepKind, string>> = {
  text: "Type",
  tap: "Tap",
  press: "Hold down",
  release: "Let go of",
  wait: "Wait",
  "let-go": "Until you let go of the key",
};
const ADD: readonly { id: StepKind; label: string }[] = [
  { id: "text", label: "Text" },
  { id: "tap", label: "Key" },
  { id: "press", label: "Hold down" },
  { id: "release", label: "Let go" },
  { id: "wait", label: "Wait" },
  { id: "let-go", label: "Until you let go" },
];

const newStep = (kind: StepKind): Step =>
  kind === "text"
    ? { id: newId(), kind, text: "" }
    : kind === "wait"
      ? { id: newId(), kind, ms: 200 }
      : kind === "let-go"
        ? { id: newId(), kind }
        : { id: newId(), kind };

/** Keys that are held down and never let go. They would stay down for good. */
function stuckIn(steps: readonly Step[]): Doing[] {
  const down = new Map<string, Doing>();
  for (const step of steps) {
    if (!("doing" in step) || !step.doing) continue;
    const key = JSON.stringify(step.doing);
    if (step.kind === "press") down.set(key, step.doing);
    if (step.kind === "release") down.delete(key);
  }
  return [...down.values()];
}

function MacroForm({ recipe, words, isNew, onChange }: FormProps<Macro>) {
  const { steps, waitMs, tapMs } = recipe;
  const [fresh, setFresh] = useState(isNew ? steps[0]?.id : undefined);
  const list = useRef<HTMLOListElement>(null);
  const write = (id: string, change: Partial<Step>) =>
    onChange({
      steps: steps.map((step) =>
        step.id === id ? ({ ...step, ...change } as Step) : step,
      ),
    });
  const add = (...next: Step[]) => {
    setFresh(next[0].id);
    onChange({ steps: [...steps, ...next] });
  };
  const move = (from: number, by: number) => {
    const to = from + by;
    if (to < 0 || to >= steps.length) return;
    const next = [...steps];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange({ steps: next });
    requestAnimationFrame(() =>
      list.current?.children[to]
        ?.querySelector<HTMLElement>(`[data-move="${by}"]:not(:disabled)`)
        ?.focus(),
    );
  };
  const stuck = stuckIn(steps);
  const isLastHeld = steps[steps.length - 1]?.kind === "press";
  const lonely = steps.find(
    (step) => step.kind === "tap" && isHeldKey(step.doing),
  );

  return (
    <>
      <Part title="One press does this" zmk="bindings">
        <ol className="w-steps" ref={list}>
          {steps.map((step, index) => (
            <li key={step.id} data-kind={step.kind}>
              <span className="w-step">
                <b>{STEP_WORDS[step.kind]}</b>
                <button
                  type="button"
                  data-move="-1"
                  aria-label="Move up"
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-move="1"
                  aria-label="Move down"
                  disabled={index === steps.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Take out"
                  onClick={() =>
                    onChange({
                      steps: steps.filter(({ id }) => id !== step.id),
                    })
                  }
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </span>
              {step.kind === "text" ? (
                <TextStep
                  value={step.text}
                  isFresh={step.id === fresh}
                  onChange={(text) => write(step.id, { text })}
                />
              ) : step.kind === "wait" ? (
                <Ms
                  label="for"
                  value={step.ms}
                  max={2000}
                  step={10}
                  onChange={(ms) => write(step.id, { ms })}
                />
              ) : step.kind === "let-go" ? null : (
                <DoingField
                  label={STEP_WORDS[step.kind]}
                  value={step.doing}
                  words={words}
                  self={recipe.id}
                  isOpenFirst={step.id === fresh}
                  onChange={(doing) => write(step.id, { doing })}
                />
              )}
            </li>
          ))}
        </ol>
        <div className="w-chips w-add">
          <Plus size={16} aria-hidden="true" />
          {ADD.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="chip"
              onClick={() => add(newStep(id))}
            >
              {label}
            </button>
          ))}
        </div>
        {stuck.length > 0 && isLastHeld && (
          <Hint>
            Add what happens while {sayDoing(stuck[0], words)} is held down.
          </Hint>
        )}
        {stuck.length > 0 && !isLastHeld && (
          <Hint
            action="Let it go"
            onAction={() =>
              onChange({
                steps: [
                  ...steps,
                  ...stuck.reverse().map(
                    (doing): Step => ({
                      id: newId(),
                      kind: "release",
                      doing,
                    }),
                  ),
                ],
              })
            }
          >
            {sayDoing(stuck[0], words)} is still held down at the end.
          </Hint>
        )}
        {stuck.length === 0 && lonely && "doing" in lonely && (
          <Hint
            action="Hold it"
            onAction={() =>
              onChange({
                steps: [
                  ...steps.map((step) =>
                    step.id === lonely.id
                      ? ({ ...step, kind: "press" } as Step)
                      : step,
                  ),
                  { id: newId(), kind: "release", doing: lonely.doing },
                ],
              })
            }
          >
            A short tap on {sayDoing(lonely.doing, words)} does little. Hold it
            for the rest?
          </Hint>
        )}
      </Part>
      <More title="Fine tuning">
        <Ms
          label="Between two keys"
          zmk="wait-ms"
          value={waitMs}
          max={200}
          onChange={(next) => onChange({ waitMs: next })}
        />
        <Ms
          label="Each key is down"
          zmk="tap-ms"
          value={tapMs}
          min={5}
          max={200}
          onChange={(next) => onChange({ tapMs: next })}
        />
        <p>Raise both to 40 if a program misses letters.</p>
      </More>
    </>
  );
}

function TextStep({
  value,
  isFresh,
  onChange,
}: {
  value: string;
  isFresh: boolean;
  onChange: (text: string) => void;
}) {
  return (
    <textarea
      className="w-text"
      aria-label="Text to type"
      placeholder="A greeting, an address, a snippet. Not a password."
      rows={2}
      value={value}
      autoFocus={isFresh}
      onChange={({ target }) => onChange(target.value)}
    />
  );
}

function Hint({
  children,
  action,
  onAction,
}: {
  children: ReactNode;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <p className="w-hint" role="status">
      <i className="look" aria-hidden="true" />
      <span>{children}</span>
      {action && (
        <Button kind="tinted" onClick={onAction}>
          {action}
        </Button>
      )}
    </p>
  );
}

// ---- One, two or three taps ---------------------------------------------------------

const TAPS = ["One tap", "Two taps", "Three taps", "Four taps"];

function TapDanceForm({ recipe, words, isNew, onChange }: FormProps<TapDance>) {
  const { taps, termMs } = recipe;
  return (
    <>
      <Part title="Tap it" zmk="bindings">
        <ol className="w-taps">
          {taps.map((doing, index) => (
            <li key={index}>
              <span className="w-dots">
                {TAPS[index]}
                <i aria-hidden="true">
                  {Array.from({ length: index + 1 }, (_, at) => (
                    <i key={at} />
                  ))}
                </i>
                {index > 1 && index === taps.length - 1 && (
                  <button
                    type="button"
                    aria-label={`Take out ${TAPS[index].toLowerCase()}`}
                    onClick={() => onChange({ taps: taps.slice(0, -1) })}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                )}
              </span>
              <DoingField
                label={TAPS[index]}
                value={doing}
                words={words}
                self={recipe.id}
                isOpenFirst={isNew && index === 0}
                onChange={(next) =>
                  onChange({
                    taps: taps.map((own, at) => (at === index ? next : own)),
                  })
                }
              />
            </li>
          ))}
        </ol>
        {taps.length < TAPS.length && (
          <Button
            className="w-plus"
            onClick={() => onChange({ taps: [...taps, undefined] })}
          >
            <Plus size={16} aria-hidden="true" />
            {TAPS[taps.length]}
          </Button>
        )}
      </Part>
      <Part title="How fast">
        <Ms
          label="Next tap within"
          zmk="tapping-term-ms"
          value={termMs}
          min={80}
          max={500}
          onChange={(next) => onChange({ termMs: next })}
        />
        <p>
          The first tap waits this long, because another one may follow. Keep it
          short.
        </p>
      </Part>
    </>
  );
}

// ---- Different with Shift -------------------------------------------------------------

function ModMorphForm({ recipe, words, isNew, onChange }: FormProps<ModMorph>) {
  const { computer } = words.context;
  const held = saysMods(recipe.mods, computer);
  return (
    <>
      <Part title="Normally" zmk="bindings">
        <DoingField
          label="Normally"
          value={recipe.plain}
          words={words}
          self={recipe.id}
          isOpenFirst={isNew}
          onChange={(plain) => onChange({ plain })}
        />
      </Part>
      <Part title="While you hold" zmk="mods">
        <Chips
          label="While you hold"
          options={MODS.map(({ id, usage }) => ({
            id,
            label: legendForUsage(usage, computer).name,
          }))}
          chosen={recipe.mods}
          onToggle={(id) => onChange({ mods: toggled(recipe.mods, id) })}
        />
      </Part>
      <Part title="Then it does">
        <DoingField
          label={`With ${held}`}
          value={recipe.other}
          words={words}
          self={recipe.id}
          onChange={(other) => onChange({ other })}
        />
      </Part>
      <Switch
        label={`${held || "It"} still counts`}
        zmk="keep-mods"
        text={`Otherwise the computer does not see ${held || "it"}.`}
        isOn={recipe.keepMods}
        onChange={(keepMods) => onChange({ keepMods })}
      />
    </>
  );
}

// ---- When a hold counts as a hold --------------------------------------------------------

type HalfKind = "key" | "layer" | "doing";

function HoldTapForm({
  recipe,
  words,
  onChange,
  onPickKeys,
}: FormProps<HoldTap>) {
  const { hold, tap, flavor, others } = recipe;
  const box = useRef<HTMLDivElement>(null);
  const pick = (index: number) => {
    onChange({ flavor: FLAVORS[index] });
    (
      box.current?.querySelectorAll('[role="radio"]')[index] as
        | HTMLElement
        | undefined
    )?.focus();
  };
  const onArrow = (event: KeyboardEvent, index: number) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[
      event.key
    ];
    if (!step) return;
    event.preventDefault();
    pick((index + step + FLAVORS.length) % FLAVORS.length);
  };

  return (
    <>
      <Part title="A hold takes" zmk="tapping-term-ms">
        <HoldPicture
          recipe={recipe}
          onTerm={(termMs) => onChange({ termMs })}
        />
      </Part>
      <Part title="It is a hold" zmk="flavor">
        <div
          ref={box}
          className="w-flavors has-pill"
          role="radiogroup"
          aria-label="It is a hold"
        >
          <Pill chosen="[aria-checked=true]" now={flavor} accent />
          {FLAVORS.map((id, index) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === flavor}
              tabIndex={id === flavor ? 0 : -1}
              onClick={() => onChange({ flavor: id })}
              onKeyDown={(event) => onArrow(event, index)}
            >
              <span>
                {FLAVOR_WORDS[id].title}
                <small>{FLAVOR_WORDS[id].text}</small>
              </span>
              <code>{id}</code>
            </button>
          ))}
        </div>
      </Part>
      <Part title="Which other keys count" zmk="hold-trigger-key-positions">
        <Few
          label="Which other keys count"
          options={[
            { id: "any", label: "All" },
            { id: "other-hand", label: "The other hand" },
            { id: "these", label: "I pick" },
          ]}
          value={others.kind}
          onChange={(kind) =>
            onChange({
              others: kind === "these" ? { kind, positions: [] } : { kind },
            })
          }
        />
        {others.kind === "other-hand" && (
          <p>
            Typing with one hand never becomes a hold. It makes two behaviors,
            one for each half.
          </p>
        )}
        {others.kind === "these" && (
          <KeysField
            label="Pick the keys that count"
            positions={others.positions}
            words={words}
            startsOpen={others.positions.length === 0}
            onChange={(positions) =>
              onChange({ others: { kind: "these", positions } })
            }
            onPickKeys={onPickKeys}
          />
        )}
      </Part>
      <More title="Fine tuning">
        <Switch
          label="Typing fast is always a tap"
          zmk="require-prior-idle-ms"
          text="A hold needs a short rest before it."
          isOn={recipe.idleMs !== undefined}
          onChange={(isOn) => onChange({ idleMs: isOn ? 150 : undefined })}
        >
          <Ms
            label="Rest before it"
            value={recipe.idleMs ?? 150}
            max={400}
            onChange={(idleMs) => onChange({ idleMs })}
          />
        </Switch>
        <Switch
          label="Tap, then hold, repeats the tap"
          zmk="quick-tap-ms"
          text="For Backspace, or aaaaa."
          isOn={recipe.quickTapMs !== undefined}
          onChange={(isOn) => onChange({ quickTapMs: isOn ? 175 : undefined })}
        >
          <Ms
            label="Pressed again within"
            value={recipe.quickTapMs ?? 175}
            max={400}
            onChange={(quickTapMs) => onChange({ quickTapMs })}
          />
        </Switch>
        <Switch
          label="Held alone, it is a tap after all"
          zmk="retro-tap"
          text="When you let go and pressed nothing else."
          isOn={recipe.retroTap}
          onChange={(retroTap) => onChange({ retroTap })}
        />
        <Switch
          label="The hold starts at once"
          zmk="hold-while-undecided"
          text="For Shift or Ctrl with the mouse."
          isOn={recipe.isEager}
          onChange={(isEager) => onChange({ isEager })}
        />
        {others.kind !== "any" && (
          <Switch
            label="Two holds go together"
            zmk="hold-trigger-on-release"
            text="Ctrl and Shift with the same hand."
            isOn={recipe.onRelease}
            onChange={(onRelease) => onChange({ onRelease })}
          />
        )}
      </More>
      <More title="What it holds and taps">
        <HalfField
          label="Hold"
          half={hold}
          kinds={["key", "layer", "doing"]}
          words={words}
          self={recipe.id}
          onChange={(next) => onChange({ hold: next })}
        />
        <HalfField
          label="Tap"
          half={tap}
          kinds={["key", "doing"]}
          words={words}
          self={recipe.id}
          onChange={(next) => onChange({ tap: next })}
        />
      </More>
    </>
  );
}

const HALF_WORDS: Readonly<Record<HalfKind, string>> = {
  key: "Any key",
  layer: "Any layer",
  doing: "Always this",
};

function HalfField({
  label,
  half,
  kinds,
  words,
  self,
  onChange,
}: {
  label: string;
  half: Half;
  kinds: HalfKind[];
  words: Words;
  self: string;
  onChange: (half: Half) => void;
}) {
  return (
    <div className="w-half">
      <span>{label}</span>
      <Few
        label={label}
        options={kinds.map((id) => ({ id, label: HALF_WORDS[id] }))}
        value={half.kind}
        onChange={(kind) => onChange({ kind })}
      />
      {half.kind === "doing" ? (
        <DoingField
          label={label}
          value={half.doing}
          words={words}
          self={self}
          isOpenFirst={!half.doing}
          onChange={(doing) => onChange({ kind: "doing", doing })}
        />
      ) : (
        <p>You choose it on each key, as with every other hold.</p>
      )}
    </div>
  );
}

// ---- Two layers open a third -----------------------------------------------------------------

function ConditionalForm({ recipe, words, onChange }: FormProps<Conditional>) {
  const { layers } = words.context;
  const { whileIds, openId } = recipe;
  const index = (id: number) => layers.findIndex((layer) => layer.id === id);
  const under =
    openId === undefined
      ? undefined
      : whileIds.find((id) => index(id) > index(openId));
  if (layers.length < 4) {
    return (
      <Hint>
        This needs four layers: the first one, two to hold, and one to open.
        Your keyboard has {layers.length}.
      </Hint>
    );
  }
  return (
    <>
      <Part title="While all of these are on" zmk="if-layers">
        <Chips
          label="While all of these are on"
          options={layerOptions(words).filter(({ id }) => index(id) > 0)}
          chosen={whileIds}
          onToggle={(id) =>
            onChange({
              whileIds: toggled(whileIds, id),
              openId: openId === id ? undefined : openId,
            })
          }
        />
      </Part>
      <Part title="Open this one" zmk="then-layer">
        <Chips
          label="Open this one"
          options={layerOptions(words)
            .filter(({ id }) => index(id) > 0)
            .map((option) => ({
              ...option,
              disabled: whileIds.includes(option.id),
            }))}
          chosen={openId === undefined ? [] : [openId]}
          onToggle={(id) =>
            onChange({ openId: openId === id ? undefined : id })
          }
        />
      </Part>
      {under !== undefined && openId !== undefined && (
        <Hint>
          {layerName(layers, openId)} lies under {layerName(layers, under)}, so
          its keys would be covered. Choose a layer further to the right.
        </Hint>
      )}
      <p className="w-note">
        Then only this opens{" "}
        {openId === undefined ? "it" : layerName(layers, openId)}. A key of its
        own for that layer stops working.
      </p>
    </>
  );
}

// ---- A knob ---------------------------------------------------------------------------------------

function EncoderForm({ recipe, words, isNew, onChange }: FormProps<Encoder>) {
  const { layers } = words.context;
  const { turns, knob } = recipe;
  const own = layers.filter(({ id }) => turns[id]);
  const free = layerOptions(words).filter(({ id }) => !turns[id]);
  return (
    <>
      <Part title="Which knob" zmk="sensors">
        <Few
          label="Which knob"
          options={["0", "1", "2", "3"].map((id) => ({
            id,
            label: `${Number(id) + 1}`,
          }))}
          value={String(knob)}
          onChange={(id) => onChange({ knob: Number(id) })}
        />
      </Part>
      {own.map(({ id }, index) => (
        <Part key={id} title={`On ${layerName(layers, id)}`}>
          <div className="w-turns">
            {(["left", "right"] as const).map((way) => (
              <div key={way}>
                {way === "left" ? (
                  <RotateCcw size={18} aria-hidden="true" />
                ) : (
                  <RotateCw size={18} aria-hidden="true" />
                )}
                <DoingField
                  label={`Turn ${way} on ${layerName(layers, id)}`}
                  placeholder={way === "left" ? "Turn left" : "Turn right"}
                  value={turns[id]?.[way]}
                  words={words}
                  self={recipe.id}
                  isOpenFirst={isNew && index === 0 && way === "left"}
                  onChange={(doing) =>
                    onChange({
                      turns: { ...turns, [id]: { ...turns[id], [way]: doing } },
                    })
                  }
                />
              </div>
            ))}
          </div>
          {own.length > 1 && (
            <Button
              className="w-plus"
              onClick={() => {
                const next = { ...turns };
                delete next[id];
                onChange({ turns: next });
              }}
            >
              <X size={16} aria-hidden="true" />
              Same as below
            </Button>
          )}
        </Part>
      ))}
      {free.length > 0 && (
        <Part title="Something else on">
          <Chips
            label="Something else on"
            options={free}
            chosen={[]}
            onToggle={(id) => onChange({ turns: { ...turns, [id]: {} } })}
          />
        </Part>
      )}
    </>
  );
}

// ---- For the next key ---------------------------------------------------------------------------------

function StickyForm({ recipe, onChange }: FormProps<Sticky>) {
  return (
    <>
      <Part title="Tap it, let go, and the next key gets" zmk="bindings">
        <Few
          label="What waits"
          options={[
            { id: "key", label: "Shift, Ctrl, any key" },
            { id: "layer", label: "A layer" },
          ]}
          value={recipe.what}
          onChange={(what) =>
            onChange({ what, quickRelease: what === "layer" })
          }
        />
      </Part>
      <Part title="How patient it is">
        <Ms
          label="It waits"
          zmk="release-after-ms"
          value={recipe.releaseAfterMs}
          min={200}
          max={5000}
          step={100}
          onChange={(releaseAfterMs) => onChange({ releaseAfterMs })}
        />
      </Part>
      <Switch
        label="Only the very next key"
        zmk="quick-release"
        text="Fast typing does not get two capitals."
        isOn={recipe.quickRelease}
        onChange={(quickRelease) => onChange({ quickRelease })}
      />
      {recipe.what === "key" && (
        <Switch
          label="Silent until then"
          zmk="lazy"
          text="So the system key alone does not open a menu."
          isOn={recipe.isLazy}
          onChange={(isLazy) => onChange({ isLazy })}
        />
      )}
    </>
  );
}
