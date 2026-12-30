// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { Check } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { linkTo, type Opened } from "../../layouts";
import { MORE, type Lost } from "../../layouts/adapt";
import type { BoardKey } from "../desk";
import { boardShape } from "../geometry";
import type { StudioModel } from "../useStudio";
import { Choice } from "../view/Choice";
import { Button } from "../view/kit";
import { Cap } from "../view/parts";
import { fitShape } from "../view/shape";
import { FILM } from "./inks";
import { Travel, type Traveller } from "./Travel";
import { RuleRow } from "./RuleRow";
import { useAdapt, type Plan } from "./useAdapt";

/** How long their keyboard is there before the keys set off. */
const LOOK_MS = 520;

interface Shown {
  /** Of the result. */
  layer: number;
  /** On which keyboard, and which of its keys. */
  isHere: boolean;
  lit?: ReadonlySet<number>;
}

/**
 * Somebody's layout and the own keyboard. The keys travel from one to the other. What
 * gets another place can be switched off one by one, and what has none is named.
 */
export function useAdaptScreen(
  studio: StudioModel,
  opened: Opened,
  onTake: (plan: Plan) => void,
) {
  const adapted = useAdapt(studio, opened);
  const { count, keysAt, result, room, theirs, viewOf, wanted, whyNot } =
    adapted;
  const [shown, setShown] = useState<Shown>({ layer: 0, isHere: false });
  /** Only while something is pointed at. */
  const [peek, setPeek] = useState<Shown>();
  const now = peek ?? shown;

  useEffect(() => {
    const timer = window.setTimeout(
      () => setShown((before) => ({ ...before, isHere: true })),
      LOOK_MS,
    );
    return () => window.clearTimeout(timer);
  }, []);

  const there = useMemo(
    () => fitShape(boardShape(opened.physical)),
    [opened.physical],
  );
  const here = useMemo(() => fitShape(studio.shape), [studio.shape]);
  const at = Math.min(now.layer, (result?.layers.length ?? 1) - 1);
  const layer = result?.layers[at];
  const of = layer?.of ?? (at === 0 ? 0 : MORE);

  const travellers = useMemo(() => {
    if (!result || !layer) return [];
    const mine = keysAt(at);
    const from: BoardKey[] = theirs[of] ?? [];
    const lost = new Set(
      result.lost.filter((it) => it.layer === of).map(({ key }) => key),
    );
    /** Keys that become a part of another one on this layer. */
    const into = new Map<number, number>();
    for (const rule of result.rules) {
      if (rule.isOff) continue;
      const spot = rule.to.find((to) => to.layer === at);
      if (!spot) continue;
      rule.from.forEach((was, index) => {
        if (was.layer !== of) return;
        const own = rule.from.length === rule.to.length ? rule.to[index] : spot;
        if (own.layer === at) into.set(was.key, own.key);
      });
    }
    const arrived = new Map<number, number>();
    layer.keys.forEach(({ from: was }, key) => {
      if (was !== undefined) arrived.set(was, key);
    });
    const all: Traveller[] = from.map((entry, key) => {
      const target = arrived.get(key);
      const goal = target ?? into.get(key);
      return {
        id: `theirs ${key}`,
        there: { key, entry },
        isLost: lost.has(key),
        here:
          goal === undefined
            ? undefined
            : {
                key: goal,
                entry: target === undefined ? undefined : mine[goal],
              },
      };
    });
    const covered = new Set(arrived.values());
    mine.forEach((entry, key) => {
      if (!covered.has(key) && here.keys[key]) {
        all.push({ id: `mine ${key}`, here: { key, entry } });
      }
    });
    return all;
  }, [at, here.keys, keysAt, layer, of, result, theirs]);

  if (!result) return undefined;
  const nameOf = (index: number) =>
    index === MORE
      ? "More"
      : opened.keymap.layers[index].name || `Layer ${index}`;
  const indexOf = (index: number) =>
    result.layers.findIndex((it) => it.of === index);
  const openerOf = (index: number) => {
    if (index === 0) return undefined;
    const base = keysAt(0);
    const intents = result.layers[0].keys;
    for (const [key, { intent }] of intents) {
      const holds =
        (intent.kind === "layer" && intent.layerId === index) ||
        (intent.kind === "hold-tap" &&
          intent.hold.kind === "layer" &&
          intent.hold.layerId === index);
      if (!holds) continue;
      if (intent.kind === "layer") return "Has its own key";
      return `Hold ${base[key].view.main}`;
    }
    const both = result.rules.find(
      ({ id, isOff }) => id === `both ${index}` && !isOff,
    );
    if (both) return both.where;
    const isOnLayer = result.layers.some(({ keys }) =>
      [...keys.values()].some(
        ({ intent }) => intent.kind === "layer" && intent.layerId === index,
      ),
    );
    return isOnLayer ? "From another layer" : "No key opens it";
  };

  const isFull = result.layers.filter((it) => it.of !== MORE).length >= room;
  const layers = [
    ...Array.from({ length: count }, (_, index) => index),
    ...(indexOf(MORE) > 0 ? [MORE] : []),
  ];
  const point = (next: Shown) => ({
    onPointerEnter: () => setPeek(next),
    onPointerLeave: () => setPeek(undefined),
    onFocus: () => setPeek(next),
    onBlur: () => setPeek(undefined),
  });

  const panel = (
    <>
      <section>
        <h3>Layers</h3>
        <div className="parts" role="group" aria-label="Layers">
          {layers.map((index) => {
            const isOn = index === MORE || wanted.has(index);
            const isBlocked = !isOn && isFull && index !== 0;
            const show: Shown = {
              layer: Math.max(0, indexOf(index)),
              isHere: true,
            };
            return (
              <button
                key={index}
                type="button"
                role="checkbox"
                aria-checked={isOn}
                disabled={isBlocked}
                data-shown={isOn && indexOf(index) === at ? "" : undefined}
                {...(isOn ? point(show) : {})}
                onClick={() => {
                  setPeek(undefined);
                  if (index === MORE) adapted.flipRule(`free ${MORE}`);
                  else adapted.flipLayer(index);
                }}
              >
                <i aria-hidden="true">
                  {isOn && <Check size={14} strokeWidth={2.5} />}
                </i>
                <span>
                  <b>{nameOf(index)}</b>
                  {isBlocked ? (
                    <small>No room for it</small>
                  ) : (
                    isOn && openerOf(index) && <small>{openerOf(index)}</small>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </section>
      {result.rules.length > 0 && (
        <section>
          <h3>New places</h3>
          <div className="parts" role="group" aria-label="New places">
            {result.rules.map((rule) => (
              <RuleRow
                key={rule.id}
                rule={rule}
                viewOf={viewOf}
                point={
                  rule.isOff || rule.to.length === 0
                    ? undefined
                    : point({
                        layer: rule.to[0].layer,
                        isHere: true,
                        lit: new Set(
                          rule.to
                            .filter(({ layer: on }) => on === rule.to[0].layer)
                            .map(({ key }) => key),
                        ),
                      })
                }
                onFlip={() => {
                  setPeek(undefined);
                  adapted.flipRule(rule.id);
                }}
              />
            ))}
          </div>
        </section>
      )}
    </>
  );

  const showLost = (it: Lost): Shown => ({
    layer: Math.max(0, indexOf(it.layer)),
    isHere: false,
    lit: new Set([it.key]),
  });
  const groups = [
    {
      title: "No place on your keyboard",
      those: result.lost.filter(({ why }) => why === "place"),
    },
    {
      title: "Not in your firmware",
      those: result.lost.filter(({ why }) => why === "firmware"),
    },
  ].filter(({ those }) => those.length > 0);

  const top = (
    <div className="g-which">
      <p>
        {layer?.of === undefined && at === 0 ? "Your first layer" : nameOf(of)}
      </p>
      <Choice
        label="Keyboard"
        options={[
          { id: "there", label: "Theirs" },
          { id: "here", label: "Yours" },
        ]}
        value={now.isHere ? "here" : "there"}
        onChange={(id) => setShown({ layer: at, isHere: id === "here" })}
      />
    </div>
  );
  const board = (
    <Travel
      travellers={travellers}
      there={there}
      here={here}
      isHere={now.isHere}
      lit={now.lit}
      label={`${nameOf(of)} on ${now.isHere ? "your" : "their"} keyboard`}
      ink={FILM}
    />
  );
  const lost =
    groups.length === 0 ? (
      <p className="g-fits">Every key has a place.</p>
    ) : (
      groups.map(({ those, title }) => (
        <div key={title} className="g-lost" role="group" aria-label={title}>
          <h2>
            {title}
            <span>{those.length}</span>
          </h2>
          <ul>
            {those.map((it) => {
              const view = viewOf(it.intent);
              return (
                <li key={`${it.layer}:${it.key}`}>
                  <button
                    type="button"
                    title={[
                      `${view.title}, on ${nameOf(it.layer)}.`,
                      it.why === "firmware" && whyNot(it.intent),
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    {...point(showLost(it))}
                    onClick={() =>
                      setShown({ ...showLost(it), lit: undefined })
                    }
                  >
                    <Cap
                      text={[view.main, view.sub].filter(Boolean).join(" ")}
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))
    );

  const { layout } = opened;
  const foot = (
    <>
      <Button
        kind="fill"
        size="m"
        disabled={result.layers.length === 1 && !wanted.has(0)}
        onClick={() => {
          const plan = adapted.build();
          if (plan) onTake(plan);
        }}
      >
        Put it on {studio.connection.device?.name ?? "your keyboard"}
      </Button>
      <a href={linkTo(layout)} target="_blank" rel="noreferrer">
        {[layout.repo, layout.licence, layout.whose].filter(Boolean).join(", ")}
      </a>
    </>
  );
  return { board, foot, lost, panel, top };
}
