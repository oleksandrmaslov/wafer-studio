// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { BehaviorParameterValueDescription } from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import { Check, Copy, Minus, Plus } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { normalizeName } from "../../behaviors/behaviorKinds";
import type { Intent } from "../model/intent";
import { layerName, readable } from "../model/view";
import type { Family } from "../model/ways";
import type { StudioModel } from "../useStudio";
import { Gesture, type GestureKind } from "../workshop/gestures";
import {
  choicesFor,
  computerParts,
  sameIntent,
  sentenceCase,
  type Entry,
} from "./catalog";
import { KeyPicker, Tile } from "./KeyPicker";
import { Button } from "./kit";
import { Pill } from "./Pill";
import { upperFirst } from "./words";

/** Lines for a config file, to take along. */
export function CodeLines({ lines, file }: { lines: string[]; file?: string }) {
  const [copied, setCopied] = useState(false);
  if (lines.length === 0) return null;
  return (
    <div className="code">
      {file && <span>In {file}</span>}
      <pre>{lines.join("\n")}</pre>
      <Button
        square
        aria-label="Copy"
        title={copied ? "Copied" : "Copy"}
        onClick={() => {
          void navigator.clipboard?.writeText(lines.join("\n")).then(
            () => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            },
            () => undefined,
          );
        }}
      >
        {copied ? (
          <Check size={16} aria-hidden="true" />
        ) : (
          <Copy size={16} aria-hidden="true" />
        )}
      </Button>
    </div>
  );
}

/** Which layer, for all behaviors that open one. */
export function LayerTiles({
  studio,
  chosen,
  withBase,
  onUse,
}: {
  studio: StudioModel;
  chosen?: number;
  /** Base is always open. Only "go there" makes sense for it. */
  withBase?: boolean;
  onUse: (layerId: number) => void;
}) {
  const { at, layers, reachOf } = studio;
  const shown = layers.filter((_, index) => withBase || index > 0);
  if (shown.length === 0) {
    return (
      <p className="none">
        There is only one layer. Add another with the plus above the keyboard.
      </p>
    );
  }
  return (
    <div className="grid has-pill">
      <Pill
        chosen=".tile[aria-pressed=true]"
        now={`${chosen} ${layers.length}`}
        accent
      />
      {shown.map(({ id }) => {
        const index = layers.findIndex((layer) => layer.id === id);
        return (
          <button
            key={id}
            type="button"
            className="tile"
            data-span="3"
            data-wide=""
            data-two=""
            aria-pressed={chosen === id}
            disabled={index === at && !withBase}
            title={index === at ? "You are on it" : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onUse(id)}
          >
            <span>{layerName(layers, id)}</span>
            <small>{upperFirst(reachOf(index, true))}</small>
          </button>
        );
      })}
    </div>
  );
}

const pictureOf = (name: string): GestureKind =>
  /tap.?dance|(^| )td/i.test(name)
    ? "tap-dance"
    : /morph/i.test(name)
      ? "morph"
      : /macro/i.test(name)
        ? "macro"
        : "tap";

/** Mouse, computers, lights, system and whatever a person has built. */
export function FamilyValues({
  studio,
  family,
  intent,
}: {
  studio: StudioModel;
  family: Family;
  intent: Intent;
}) {
  const { apply, catalog, context, selected } = studio;
  const use = (next: Intent) => apply("changing a key", selected, () => next);
  const tile = (entry: Entry) => (
    <Tile
      key={entry.id}
      entry={entry}
      isOn={sameIntent(intent, entry.intent)}
      onUse={() => use(entry.intent)}
    />
  );
  const { behaviorIds } = family;
  const takesValues = behaviorIds.filter((id) =>
    catalog.behaviors[id].metadata.some(({ param1 }) =>
      param1.some(
        ({ hidUsage, layerId, range }) => hidUsage ?? layerId ?? range,
      ),
    ),
  );
  const plain = behaviorIds.filter((id) => !takesValues.includes(id));

  return (
    <div className="scroll">
      <Pill
        chosen=".tile[aria-pressed=true]"
        now={JSON.stringify(intent)}
        accent
      />
      {family.need && (
        <section className="need">
          <p>{family.need.text}</p>
          <CodeLines lines={family.need.lines} file={family.need.file} />
          {family.need.lines.length > 0 && (
            <p>Build the firmware once more, and it appears here by itself.</p>
          )}
        </section>
      )}
      {family.id === "connect" ? (
        computerParts(context).map(({ title, entries }) => (
          <section key={title}>
            <h3>{title}</h3>
            <div className="grid">{entries.map(tile)}</div>
          </section>
        ))
      ) : family.id === "yours" ? (
        plain.map((id) => (
          <OwnBehavior
            key={id}
            name={readable(catalog.behaviors[id].displayName)}
            isOn={intent.kind === "action" && intent.behaviorId === id}
            entries={choicesFor(id, catalog, context)}
            tile={tile}
            onUse={() =>
              use({ kind: "action", behaviorId: id, param1: 0, param2: 0 })
            }
          />
        ))
      ) : family.id === "system" ? (
        <section>
          <div className="grid">
            {plain.flatMap((id) => choicesFor(id, catalog, context)).map(tile)}
          </div>
        </section>
      ) : (
        plain.map((id) => (
          <section key={id}>
            {(plain.length > 1 || family.id !== "mouse") && (
              <h3>{sentenceCase(catalog.behaviors[id].displayName)}</h3>
            )}
            <Constants
              studio={studio}
              behaviorId={id}
              intent={intent}
              tile={tile}
              onUse={use}
            />
          </section>
        ))
      )}
      {takesValues.map((id) => (
        <WithValues
          key={id}
          studio={studio}
          behaviorId={id}
          intent={intent}
          onUse={use}
        />
      ))}
      {family.closed.length > 0 && (
        <p className="none">
          {`${family.closed.map(sentenceCase).join(" and ")} can only be set in the keymap file. ZMK does not let an app do it yet.`}
        </p>
      )}
    </div>
  );
}

function OwnBehavior({
  name,
  isOn,
  entries,
  tile,
  onUse,
}: {
  name: string;
  isOn: boolean;
  entries: Entry[];
  tile: (entry: Entry) => ReactNode;
  onUse: () => void;
}) {
  // One without values is one big tile, with a picture of how it works.
  if (entries.length <= 1) {
    return (
      <button
        type="button"
        className="tile own"
        aria-pressed={isOn}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onUse}
      >
        <Gesture kind={pictureOf(name)} />
        <span>{name}</span>
      </button>
    );
  }
  return (
    <section>
      <h3>{name}</h3>
      <div className="grid">{entries.map(tile)}</div>
    </section>
  );
}

interface Pair {
  label: string;
  less?: Entry;
  more?: Entry;
}

/** "Hue Up" and "Hue Down" are one thing with a minus and a plus. */
function pairsOf(entries: Entry[]) {
  const pairs = new Map<string, Pair>();
  const rest: Entry[] = [];
  for (const entry of entries) {
    const text = entry.text;
    const after = /^(.+) (up|down)$/i.exec(text);
    const before = /^(increase|decrease|next|previous) (.+)$/i.exec(text);
    const label = after?.[1] ?? before?.[2];
    const word = (after?.[2] ?? before?.[1])?.toLocaleLowerCase();
    if (!label || !word) {
      rest.push(entry);
      continue;
    }
    const key = normalizeName(label);
    const pair = pairs.get(key) ?? { label: upperFirst(label) };
    if (["up", "increase", "next"].includes(word)) pair.more = entry;
    else pair.less = entry;
    pairs.set(key, pair);
  }
  return { pairs: [...pairs.values()], rest };
}

function Constants({
  studio,
  behaviorId,
  intent,
  tile,
  onUse,
}: {
  studio: StudioModel;
  behaviorId: number;
  intent: Intent;
  tile: (entry: Entry) => ReactNode;
  onUse: (intent: Intent) => void;
}) {
  const { catalog, context } = studio;
  const { pairs, rest } = useMemo(
    () => pairsOf(choicesFor(behaviorId, catalog, context)),
    [behaviorId, catalog, context],
  );
  const ranges = catalog.behaviors[behaviorId].metadata.flatMap(
    ({ param1, param2 }) => {
      const range = param2.find((value) => value.range)?.range;
      return range
        ? param1.flatMap(({ constant, name }) =>
            constant === undefined ? [] : [{ constant, name, range }],
          )
        : [];
    },
  );
  const step = (entry: Entry | undefined, icon: ReactNode) =>
    entry && (
      <button
        type="button"
        className="tile"
        aria-pressed={sameIntent(intent, entry.intent)}
        aria-label={entry.name}
        title={entry.name}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onUse(entry.intent)}
      >
        {icon}
      </button>
    );
  return (
    <>
      {rest.length > 0 && <div className="grid">{rest.map(tile)}</div>}
      {pairs.length > 0 && (
        <div className="pairs">
          {pairs.map(({ label, less, more }) => (
            <div key={label} className="pair">
              <span>{label}</span>
              {step(less, <Minus size={16} aria-hidden="true" />)}
              {step(more, <Plus size={16} aria-hidden="true" />)}
            </div>
          ))}
        </div>
      )}
      {ranges.map(({ constant, name, range }) => {
        const isOn =
          intent.kind === "action" &&
          intent.behaviorId === behaviorId &&
          intent.param1 === constant;
        return (
          <RangeField
            key={constant}
            label={sentenceCase(name)}
            min={range.min}
            max={range.max}
            value={isOn ? intent.param2 : undefined}
            onUse={(param2) =>
              onUse({ kind: "action", behaviorId, param1: constant, param2 })
            }
          />
        );
      })}
    </>
  );
}

function RangeField({
  label,
  min,
  max,
  value,
  onUse,
}: {
  label: string;
  min: number;
  max: number;
  /** Undefined while the key does something else. */
  value?: number;
  onUse: (value: number) => void;
}) {
  const [moved, setMoved] = useState<number>();
  const shown = moved ?? value ?? Math.round((min + max) / 2);
  const commit = () => {
    if (moved === undefined) return;
    onUse(moved);
    setMoved(undefined);
  };
  return (
    <label className="range" data-on={value === undefined ? undefined : ""}>
      <span>{label}</span>
      <output>{value === undefined && moved === undefined ? "" : shown}</output>
      <input
        type="range"
        min={min}
        max={max}
        value={shown}
        style={{ ["--at" as string]: (shown - min) / (max - min || 1) }}
        onChange={(event) => setMoved(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </label>
  );
}

const kindOf = (values: BehaviorParameterValueDescription[]) =>
  values.some(({ hidUsage }) => hidUsage)
    ? "key"
    : values.some(({ layerId }) => layerId)
      ? "layer"
      : values.some(({ range }) => range)
        ? "range"
        : values.some(({ constant }) => constant !== undefined)
          ? "constant"
          : "nothing";

/**
 * A behavior nobody here has ever seen: a macro with two values, a hold-tap of
 * somebody's own. The firmware says what goes in, and each value gets the same
 * picker as everywhere else.
 */
function WithValues({
  studio,
  behaviorId,
  intent,
  onUse,
}: {
  studio: StudioModel;
  behaviorId: number;
  intent: Intent;
  onUse: (intent: Intent) => void;
}) {
  const { catalog, computer, listening } = studio;
  const { displayName, metadata } = catalog.behaviors[behaviorId];
  const isOn = intent.kind === "action" && intent.behaviorId === behaviorId;
  const [draft, setDraft] = useState<[number?, number?]>(
    isOn ? [intent.param1, intent.param2] : [],
  );
  const slots = [metadata[0].param1, metadata[0].param2].filter(
    (values) => kindOf(values) !== "nothing",
  );
  const [open, setOpen] = useState(0);
  const set = (value: number) => {
    const next: [number?, number?] = [...draft];
    next[open] = value;
    setDraft(next);
    if (slots.every((_, index) => next[index] !== undefined)) {
      onUse({
        kind: "action",
        behaviorId,
        param1: next[0] ?? 0,
        param2: next[1] ?? 0,
      });
    } else setOpen(slots.findIndex((_, index) => next[index] === undefined));
  };
  const values = slots[open] ?? [];
  const kind = kindOf(values);
  return (
    <section className="with-values">
      <h3>{readable(displayName)}</h3>
      {slots.length > 1 && (
        <div className="slots">
          {slots.map((slot, index) => (
            <button
              key={index}
              type="button"
              className="chip"
              aria-pressed={index === open}
              onClick={() => setOpen(index)}
            >
              {slot.find(({ name }) => name)?.name ?? `Value ${index + 1}`}
            </button>
          ))}
        </div>
      )}
      {kind === "key" && (
        <KeyPicker
          computer={computer}
          usage={draft[open]}
          anchor={open}
          listens={Boolean(listening)}
          onUse={set}
        />
      )}
      {kind === "layer" && (
        <LayerTiles studio={studio} chosen={draft[open]} onUse={set} />
      )}
      {kind === "range" &&
        values.map(({ name, range }) =>
          range ? (
            <RangeField
              key={name}
              label={name}
              min={range.min}
              max={range.max}
              value={draft[open]}
              onUse={set}
            />
          ) : null,
        )}
      {kind === "constant" && (
        <div className="grid">
          {values.map(({ constant, name }) =>
            constant === undefined ? null : (
              <button
                key={constant}
                type="button"
                className="tile"
                data-span="2"
                aria-pressed={draft[open] === constant}
                onClick={() => set(constant)}
              >
                {sentenceCase(name)}
              </button>
            ),
          )}
        </div>
      )}
    </section>
  );
}
