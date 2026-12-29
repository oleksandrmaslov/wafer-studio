// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  getHidBaseUsage,
  getHidImplicitModifierMask,
  withHidImplicitModifiers,
} from "../../behaviors/actionCatalog";
import { isModifierCode, usageForCode } from "../../keyboard/typeThrough";
import type { PressMode } from "../model/intent";
import { legendForUsage, type Computer } from "../model/computer";
import {
  allOptions,
  capText,
  canTakeMods,
  LAYER_MODES,
  search,
  zmkText,
  type Option,
} from "./doings";
import { Chips, Few } from "./fields";
import { MODS, sayDoing, type Doing, type Mod, type Words } from "./model";

const MASKS: Readonly<Record<Mod, number>> = {
  ctrl: 0x01,
  shift: 0x02,
  alt: 0x04,
  gui: 0x08,
};
const MODES: readonly { id: PressMode; label: string }[] = [
  { id: "normal", label: "Press" },
  { id: "next", label: "Next key" },
  { id: "lock", label: "Stays down" },
];

/** What is held right now, as ZMK writes it into a key. */
function heldMask(event: KeyboardEvent): number {
  // On Windows AltGr says that Ctrl and Alt are down, which they are not.
  const isAltGr = event.getModifierState("AltGraph");
  return (
    (event.ctrlKey && !isAltGr ? 0x01 : 0) |
    (event.shiftKey ? 0x02 : 0) |
    (isAltGr ? 0x40 : event.altKey ? 0x04 : 0) |
    (event.metaKey ? 0x08 : 0)
  );
}

/**
 * What something does. Click it and press the key you mean: it is taken at
 * once. If it was a letter you can go on typing, and it turns into a search for
 * a key, a layer, a mouse button or anything else the keyboard can do. So there
 * is nothing to choose first, and nothing to confirm.
 */
export function DoingField({
  label,
  value,
  words,
  self,
  placeholder = "Choose",
  isOpenFirst,
  onChange,
}: {
  label: string;
  value: Doing | undefined;
  words: Words;
  /** The recipe this belongs to. */
  self?: string;
  placeholder?: string;
  /** Open at once, because it is the next thing to do. */
  isOpenFirst?: boolean;
  onChange: (doing: Doing | undefined) => void;
}) {
  const [isOpen, setOpen] = useState(Boolean(isOpenFirst));
  const field = useRef<HTMLButtonElement>(null);
  const cap = value && capText(value, words.context.computer);

  const close = (keepFocus: boolean) => {
    setOpen(false);
    if (keepFocus) requestAnimationFrame(() => field.current?.focus());
  };

  if (isOpen) {
    return (
      <Finder
        label={label}
        value={value}
        words={words}
        self={self}
        onChange={onChange}
        onClose={close}
      />
    );
  }
  return (
    <button
      ref={field}
      type="button"
      className="w-doing"
      aria-label={`${label}: ${sayDoing(value, words) || "nothing chosen"}`}
      data-empty={value ? undefined : ""}
      onClick={() => setOpen(true)}
    >
      {cap && <span className="cap">{cap}</span>}
      <span>{sayDoing(value, words) || placeholder}</span>
      {value && <code>{zmkText(value, words)}</code>}
    </button>
  );
}

function Finder({
  label,
  value,
  words,
  self,
  onChange,
  onClose,
}: {
  label: string;
  value: Doing | undefined;
  words: Words;
  self?: string;
  onChange: (doing: Doing | undefined) => void;
  onClose: (keepFocus: boolean) => void;
}) {
  const { computer } = words.context;
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  /** What was here before you started typing. A search gives it back. */
  const before = useRef(value);
  const pending = useRef<string>();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  const options = useMemo(() => allOptions(words, self), [self, words]);
  const found = useMemo(
    () => search(text, options, computer),
    [computer, options, text],
  );
  const isSearching = text.trim() !== "";

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  useEffect(() => {
    box.current
      ?.querySelector('[role="option"][aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [active, found]);

  const take = (doing: Doing) => {
    onChange(doing);
    onClose(true);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Nothing in here is a shortcut for the rest of Studio.
    event.stopPropagation();
    if (isModifierCode(event.code)) {
      if (!event.repeat && text === "") pending.current = event.code;
      return;
    }
    pending.current = undefined;

    if (text !== "") {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((at) => (at + step + found.length) % (found.length || 1));
      } else if (event.key === "Enter") {
        event.preventDefault();
        const option = found[active];
        if (option) take(option.doing);
      } else if (event.key === "Escape") {
        event.preventDefault();
        onChange(before.current);
        onClose(true);
      }
      return;
    }

    if (event.repeat) return;
    const base = usageForCode(event.code);
    const usage =
      base === undefined
        ? undefined
        : withHidImplicitModifiers(base, heldMask(event));
    const isAltGr = event.getModifierState("AltGraph");
    const isLetter =
      [...event.key].length === 1 &&
      event.key !== " " &&
      !event.metaKey &&
      (isAltGr || (!event.ctrlKey && !event.altKey));
    if (isLetter) {
      // Taken at once, and at the same time the first letter of a search.
      before.current = value;
      if (usage !== undefined) onChange({ kind: "key", usage, mode: "normal" });
      return;
    }
    if (usage === undefined) return;
    event.preventDefault();
    take({ kind: "key", usage, mode: "normal" });
  };

  const onKeyUp = (event: KeyboardEvent) => {
    if (pending.current !== event.code) return;
    pending.current = undefined;
    const usage = usageForCode(event.code);
    if (usage !== undefined) take({ kind: "key", usage, mode: "normal" });
  };

  return (
    <div
      ref={box}
      className="w-finder"
      role="group"
      aria-label={label}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onClose(false);
      }}
    >
      <div className="w-ask">
        <i aria-hidden="true" />
        <input
          ref={input}
          value={text}
          role="combobox"
          aria-expanded={isSearching}
          aria-controls={id}
          aria-activedescendant={
            isSearching && found[active] ? `${id}-${active}` : undefined
          }
          aria-label={`${label}. Press the key, or type what you look for.`}
          placeholder="Press the key, or type a word"
          autoComplete="off"
          spellCheck={false}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onChange={({ target }) => {
            const next = target.value;
            // From the second letter on it is a word and not a key.
            if ([...next].length > 1 && [...text].length <= 1) {
              onChange(before.current);
            }
            setText(next);
            setActive(0);
          }}
        />
      </div>

      {isSearching ? (
        <div
          id={id}
          className="w-found"
          role="listbox"
          aria-label="Found"
          tabIndex={-1}
        >
          {found.map((option, index) => (
            <Row
              key={option.id}
              id={`${id}-${index}`}
              option={option}
              computer={computer}
              isActive={index === active}
              onPoint={() => setActive(index)}
              onTake={() => take(option.doing)}
            />
          ))}
          {found.length === 0 && (
            <p>Nothing is called {text.trim()}. Try copy, volume or a layer.</p>
          )}
        </div>
      ) : (
        <div className="w-browse" tabIndex={-1}>
          {value && (
            <Refine value={value} computer={computer} onChange={onChange} />
          )}
          {options.groups.map(({ name, options: own }) => (
            <div key={name}>
              <h5>{name}</h5>
              <div className="w-chips">
                {own.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className="chip"
                    title={option.zmk}
                    onClick={() => take(option.doing)}
                  >
                    {name === "Layers"
                      ? option.name.replace(/ while held$/, "")
                      : option.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({
  id,
  option,
  computer,
  isActive,
  onPoint,
  onTake,
}: {
  id: string;
  option: Option;
  computer: Computer;
  isActive: boolean;
  onPoint: () => void;
  onTake: () => void;
}) {
  const cap = capText(option.doing, computer);
  return (
    <button
      id={id}
      type="button"
      role="option"
      aria-selected={isActive}
      tabIndex={-1}
      onPointerMove={() => !isActive && onPoint()}
      // The search keeps the focus.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onTake}
    >
      <span className="cap" data-none={cap ? undefined : ""}>
        {cap}
      </span>
      <span>{option.name}</span>
      <code>{option.zmk}</code>
    </button>
  );
}

/** The same thing in another way: with Ctrl, only for the next key, and so on. */
function Refine({
  value,
  computer,
  onChange,
}: {
  value: Doing;
  computer: Computer;
  onChange: (doing: Doing) => void;
}) {
  if (value.kind === "layer") {
    return (
      <div>
        <h5>How it opens</h5>
        <Few
          label="How it opens"
          options={LAYER_MODES}
          value={value.mode}
          onChange={(mode) => onChange({ ...value, mode })}
        />
      </div>
    );
  }
  if (value.kind !== "key") return null;
  const mask = getHidImplicitModifierMask(value.usage);
  return (
    <div>
      {canTakeMods(value) && (
        <>
          <h5>Together with</h5>
          <Chips
            label="Together with"
            options={MODS.map(({ id, usage }) => ({
              id,
              label: legendForUsage(usage, computer).name,
            }))}
            chosen={MODS.filter(({ id }) => mask & (MASKS[id] * 0x11)).map(
              ({ id }) => id,
            )}
            onToggle={(id) => {
              const both = MASKS[id] * 0x11;
              onChange({
                ...value,
                usage: withHidImplicitModifiers(
                  getHidBaseUsage(value.usage),
                  mask & both ? mask & ~both : mask | MASKS[id],
                ),
              });
            }}
          />
        </>
      )}
      <h5>How</h5>
      <Few
        label="How"
        options={MODES}
        value={value.mode}
        onChange={(mode) => onChange({ ...value, mode })}
      />
    </div>
  );
}
