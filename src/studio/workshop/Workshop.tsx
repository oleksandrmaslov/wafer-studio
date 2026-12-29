// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ArrowLeft, Check, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { StudioModel } from "../useStudio";
import { Button } from "../view/kit";
import { onAKey, writeDevicetree, type Devicetree } from "./devicetree";
import { Code, CopyButton, More, Part } from "./fields";
import { Form } from "./forms";
import { Gesture } from "./gestures";
import type { OnPickKeys } from "./KeysField";
import {
  autoName,
  isBehavior,
  isUntouched,
  missing,
  nameOf,
  newRecipe,
  sayRecipe,
  startOf,
  STARTS,
  type Recipe,
  type StartId,
  type Words,
} from "./model";
import { NextFirmware } from "../firmware/NextFirmware";
import { GitHubCard, GitHubPage } from "../github/GitHub";
import { InTheFirmware, TwoWays, WhatGoesWhere } from "../firmware/Ways";
import { layerName } from "../model/view";
import { namesInStudio, stateOf, useWorkshop, type RecipeState } from "./store";
import "./workshop.css";

/**
 * Everything that comes with the firmware: what is in it, what the next one
 * brings, and what ZMK can do that nobody can switch on from here.
 */
export function Workshop({
  studio,
  onPickKeys,
}: {
  studio: StudioModel;
  /** Called with the keys to choose on the board, and with nothing to end it. */
  onPickKeys: OnPickKeys;
}) {
  const { recipes, words, change } = useWorkshop(studio);
  const [open, setOpen] = useState<{ id: string; isNew: boolean }>();
  const [gone, setGone] = useState<{ recipe: Recipe; at: number }>();
  const [isMore, setMore] = useState(false);
  const [isOnGitHub, setOnGitHub] = useState(false);
  const recipe = recipes.find(({ id }) => id === open?.id);

  const start = (id: StartId) => {
    const next = newRecipe(
      id,
      studio.shape,
      studio.layers.map((layer) => layer.id),
    );
    change((before) => [...before, next]);
    setGone(undefined);
    setOpen({ id: next.id, isNew: true });
  };
  const leave = () => {
    if (recipe && isUntouched(recipe)) {
      change((before) => before.filter(({ id }) => id !== recipe.id));
    }
    setOpen(undefined);
  };
  const remove = (one: Recipe) => {
    setGone({ recipe: one, at: recipes.indexOf(one) });
    setOpen(undefined);
    change((before) => before.filter(({ id }) => id !== one.id));
  };

  return (
    <div
      className="w-shop"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Everywhere else in Studio it would close the whole panel.
        event.stopPropagation();
        if (recipe) leave();
      }}
    >
      {isOnGitHub ? (
        <GitHubPage studio={studio} onBack={() => setOnGitHub(false)} />
      ) : isMore ? (
        <WhatGoesWhere studio={studio} onBack={() => setMore(false)} />
      ) : recipe ? (
        <Editor
          key={recipe.id}
          recipe={recipe}
          words={words}
          isNew={open?.isNew ?? false}
          onPickKeys={onPickKeys}
          onChange={(next) =>
            change((before) =>
              before.map((one) =>
                one.id === recipe.id ? ({ ...one, ...next } as Recipe) : one,
              ),
            )
          }
          onLeave={leave}
          onRemove={() => remove(recipe)}
        />
      ) : (
        <Home
          onGitHub={() => setOnGitHub(true)}
          onMore={() => setMore(true)}
          studio={studio}
          recipes={recipes}
          words={words}
          gone={gone?.recipe}
          onStart={start}
          onOpen={(id) => setOpen({ id, isNew: false })}
          onBack={() => {
            if (!gone) return;
            change((before) => [
              ...before.slice(0, gone.at),
              gone.recipe,
              ...before.slice(gone.at),
            ]);
            setGone(undefined);
          }}
          onSent={(ids) =>
            change((before) =>
              before.map((one) =>
                ids.includes(one.id)
                  ? {
                      ...one,
                      isSent: true,
                      sentText: writeDevicetree([one], words).text,
                    }
                  : one,
              ),
            )
          }
        />
      )}
    </div>
  );
}

// ---- The list ---------------------------------------------------------------------

const STATE_WORDS: Readonly<Record<RecipeState, string>> = {
  open: "Not finished",
  new: "New",
  copied: "Copied",
  changed: "Changed",
  there: "On your keyboard",
};

function Home({
  studio,
  recipes,
  words,
  gone,
  onStart,
  onOpen,
  onBack,
  onSent,
  onGitHub,
  onMore,
}: {
  studio: StudioModel;
  recipes: Recipe[];
  words: Words;
  gone?: Recipe;
  onStart: (id: StartId) => void;
  onOpen: (id: string) => void;
  onBack: () => void;
  onSent: (ids: string[]) => void;
  onGitHub: () => void;
  onMore: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const onOpenFile = () => file.current?.click();
  const states = useMemo(
    () => new Map(recipes.map((recipe) => [recipe.id, stateOf(recipe, words)])),
    [recipes, words],
  );
  const code = useMemo(() => writeDevicetree(recipes, words), [recipes, words]);
  const all = [...states.values()].filter((state) => state !== "open");
  // Combos, knobs and layers cannot be seen from here. They count as built
  // together with the others.
  const isSeen = all.includes("there");
  const open = recipes.filter((recipe) => {
    const state = states.get(recipe.id);
    return (
      state === "new" ||
      state === "changed" ||
      (state === "copied" && (isBehavior(recipe) || !isSeen))
    );
  });
  const { github, own } = studio;
  // What is on GitHub is on its way, whichever button has brought it there.
  const isThere =
    Boolean(github.commit) && github.pending.length === 0 && !github.isBusy;
  const ids = code.ids.join(" ");
  useEffect(() => {
    if (isThere && ids) onSent(ids.split(" "));
    // Once for each save, not for each of the parent's functions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, isThere]);
  const count = own.later.length;
  const waiting = [
    ...open.map((recipe) => nameOf(recipe, words)),
    ...(count > 0
      ? [`${count} ${count === 1 ? "key that needs" : "keys that need"} it`]
      : []),
    ...(own.spare ? [`Room for ${own.spare} more layers`] : []),
    ...(studio.hasOwnCode ? ["What you wrote in the code"] : []),
  ];
  const reported = recipes.filter(
    (recipe) => isBehavior(recipe) && states.get(recipe.id) === "there",
  );

  return (
    <div className="scroll w-home">
      <TwoWays onMore={onMore} />
      {gone && (
        <p className="w-hint" role="status">
          <span>{nameOf(gone, words)} is gone.</span>
          <Button kind="tinted" onClick={onBack}>
            Bring it back
          </Button>
        </p>
      )}
      <NextFirmware
        studio={studio}
        onGitHub={onGitHub}
        waiting={waiting}
        onSent={() => onSent(code.ids)}
        onOpenFile={onOpenFile}
      >
        {code.ids.length > 0 && (
          <NewLines
            code={code}
            words={words}
            onCopied={() => {
              onSent(code.ids);
              studio.newFirmware.markSent();
            }}
          />
        )}
      </NextFirmware>
      <GitHubCard github={studio.github} onOpen={onGitHub} />
      <InTheFirmware studio={studio} onOpenFile={onOpenFile} />
      {recipes.length > 0 ? (
        <>
          <h3>What you built</h3>
          <ol className="w-list">
            {recipes.map((recipe) => {
              const state = states.get(recipe.id) ?? "open";
              return (
                <li key={recipe.id}>
                  <button type="button" onClick={() => onOpen(recipe.id)}>
                    <Gesture kind={startOf(recipe).gesture} />
                    <span>
                      {nameOf(recipe, words)}
                      <small>
                        {state === "open"
                          ? missing(recipe, words)
                          : sayRecipe(recipe, words)}
                      </small>
                    </span>
                    <span className="w-state" data-state={state}>
                      {state === "there" ? (
                        <Check size={16} aria-label={STATE_WORDS[state]} />
                      ) : (
                        STATE_WORDS[state]
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <PutOnKey own={reported} words={words} studio={studio} />
        </>
      ) : null}
      <h3>What do you want to build?</h3>
      <ol className="w-list w-starts">
        {STARTS.map(({ id, title, text, zmk, gesture }) => (
          <li key={id}>
            <button type="button" onClick={() => onStart(id)}>
              <Gesture kind={gesture} />
              <span>{title}</span>
              <small>{zmk}</small>
              <small>{text}</small>
            </button>
          </li>
        ))}
      </ol>
      <input
        ref={file}
        type="file"
        accept=".keymap,.dtsi,.txt"
        hidden
        onChange={(event) => {
          const [chosen] = event.target.files ?? [];
          event.target.value = "";
          if (chosen) void studio.openKeymap(chosen);
        }}
      />
    </div>
  );
}

/** Only what is new, for who keeps the .keymap by hand. */
function NewLines({
  code,
  words,
  onCopied,
}: {
  code: Devicetree;
  words: Words;
  onCopied: () => void;
}) {
  const { layers } = words.context;
  const marked = `/* Built in Wafer Studio. Replace this block when you copy it again. */\n${code.text}/* End of the block from Wafer Studio. */\n`;
  return (
    <More title="Only copy what is new">
      <span>
        Into your <code>.keymap</code>, above <code>keymap {"{"}</code>.
      </span>
      <CopyButton
        isBig
        kind="tinted"
        text={marked}
        label="Copy the code"
        onCopied={onCopied}
      />
      {[...code.sensors].map(([layerId, line]) => (
        <Line
          key={layerId}
          text={line}
          where={`Inside the layer ${layerName(layers, layerId)} of that file`}
        />
      ))}
      {code.conf.length > 0 && (
        <Line text={code.conf.join("\n")} where="Into your .conf file" />
      )}
      {code.guessed.length > 0 && (
        <p>
          Check {code.guessed.join(", ")}. The keyboard does not tell how it is
          called in your file.
        </p>
      )}
      {code.notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
      <Code text={marked} />
    </More>
  );
}

function Line({ text, where }: { text: string; where: string }) {
  return (
    <div className="w-line">
      <span>{where}</span>
      <CopyButton kind="ghost" text={text} label="Copy" />
      <pre>{text}</pre>
    </div>
  );
}

type Placing = NonNullable<Parameters<StudioModel["setPlacing"]>[0]>;

/** What clicking keys on the board does with something that is built. */
function placingFor(
  recipe: Recipe,
  name: string,
  behaviorId: number,
): Placing | undefined {
  const action = (param1 = 0, param2 = 0) =>
    ({ kind: "action", behaviorId, param1, param2 }) as const;
  if (recipe.kind === "sticky") {
    const isKey = recipe.what === "key";
    return {
      label: name,
      note: isKey
        ? "Click Shift, Ctrl and the like. They stay what they are."
        : "Click the keys that open a layer.",
      once: false,
      make: (intent) =>
        isKey && intent.kind === "press"
          ? action(intent.usage)
          : !isKey && intent.kind === "layer"
            ? action(intent.layerId)
            : intent,
    };
  }
  if (recipe.kind !== "hold-tap") {
    return { label: name, once: true, make: () => action() };
  }
  const [hold, tap] = [recipe.hold, recipe.tap].map((half) => {
    if (half.kind !== "doing") return undefined;
    if (half.doing?.kind === "key") return half.doing.usage;
    if (half.doing?.kind === "layer") return half.doing.layerId;
    // A mouse button or a macro. Its value is not a key, so leave it alone.
    return half.doing?.kind === "nothing" ? 0 : NaN;
  });
  if (Number.isNaN(hold) || Number.isNaN(tap)) return undefined;
  if (hold !== undefined && tap !== undefined) {
    return { label: name, once: true, make: () => action(hold, tap) };
  }
  return {
    label: name,
    note: "Click the keys that have a hold. It stays, only the timing is new.",
    once: false,
    make: (intent) =>
      intent.kind === "hold-tap" &&
      (intent.hold.kind === "layer") === (recipe.hold.kind === "layer")
        ? { ...intent, behaviorId }
        : intent,
  };
}

/** Built and flashed: now it only needs a key. */
function PutOnKey({
  own,
  words,
  studio,
}: {
  own: Recipe[];
  words: Words;
  studio: StudioModel;
}) {
  const behaviors = Object.values(words.context.catalog.behaviors);
  const ready = own.flatMap((recipe) =>
    namesInStudio(recipe, words).flatMap((name) => {
      const found = behaviors.find(({ displayName }) => displayName === name);
      const placing = found && placingFor(recipe, name, found.id);
      return placing ? [{ name, placing }] : [];
    }),
  );
  if (ready.length === 0) return null;
  return (
    <div className="w-put">
      <span>Put it on a key</span>
      <div className="w-chips">
        {ready.map(({ name, placing }) => (
          <button
            key={name}
            type="button"
            className="chip"
            onClick={() => studio.setPlacing(placing)}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---- One of them ------------------------------------------------------------------------

function Editor({
  recipe,
  words,
  isNew,
  onPickKeys,
  onChange,
  onLeave,
  onRemove,
}: {
  recipe: Recipe;
  words: Words;
  isNew: boolean;
  onPickKeys: OnPickKeys;
  onChange: (change: Partial<Recipe>) => void;
  onLeave: () => void;
  onRemove: () => void;
}) {
  const start = startOf(recipe);
  const open = missing(recipe, words);
  const code = useMemo(() => writeDevicetree([recipe], words), [recipe, words]);
  const head = useRef<HTMLElement>(null);
  const usage = onAKey(recipe, words);

  useEffect(() => {
    // Only when no field has taken the focus for itself.
    if (document.activeElement === document.body) {
      head.current?.querySelector("button")?.focus({ preventScroll: true });
    }
  }, []);

  return (
    <>
      <header className="w-head" ref={head}>
        <Button
          square
          aria-label="Back to the list"
          title="Back"
          onClick={onLeave}
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Button>
        <span>
          <b>{start.title}</b>
          <small>{start.zmk}</small>
        </span>
        <Button
          square
          aria-label="Remove it"
          title="Remove it"
          onClick={onRemove}
        >
          <Trash2 size={18} aria-hidden="true" />
        </Button>
      </header>
      <div className="scroll w-form">
        <Form
          recipe={recipe}
          words={words}
          isNew={isNew}
          onChange={onChange}
          onPickKeys={onPickKeys}
        />
        <Part
          title="Call it"
          zmk={isBehavior(recipe) ? "display-name" : undefined}
        >
          <input
            className="w-name"
            aria-label="Name"
            value={recipe.name}
            maxLength={28}
            placeholder={autoName(recipe, words)}
            onChange={({ target }) => onChange({ name: target.value })}
          />
          {usage && !open && (
            <p>
              On a key it is <code>{usage}</code>
            </p>
          )}
        </Part>
        {code.text && (
          <More
            title="Show the code"
            action={
              <CopyButton
                kind="ghost"
                text={code.text}
                label="Copy"
                onCopied={() => onChange({ isSent: true, sentText: code.text })}
              />
            }
          >
            <Code text={code.text} />
          </More>
        )}
      </div>
      <footer className="w-foot">
        {open ? (
          <p role="status">{open}</p>
        ) : (
          <Button kind="fill" size="m" onClick={onLeave}>
            Done
          </Button>
        )}
      </footer>
    </>
  );
}
