// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ArrowLeft, Code, Keyboard, Plus, Search } from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  linkTo,
  loadLayouts,
  openLayout,
  viewsOf,
  type Collection,
  type Layout,
  type Opened,
  type Trait,
} from "../../layouts";
import { boardShape } from "../geometry";
import { film } from "../light/engine";
import { drawSplit, type SplitState } from "../light/split";
import { bindingText } from "../model/keymapFile";
import { DrawnBoard, type Ink } from "../view/DrawnBoard";
import { Way } from "../view/Hello";
import { Button } from "../view/kit";
import { Logo } from "../view/Mark";
import { fitShape } from "../view/shape";
import { Fit } from "./Fit";
import "./gallery.css";

const ADD =
  "https://github.com/oleksandrmaslov/wafer-studio/blob/main/src/layouts/list.txt";

/** On the page. The keys are black in the light and in the dark, as everywhere. */
const PAGE: Ink = {
  key: "var(--key)",
  edge: "none",
  hole: "var(--through)",
  legend: "#fff",
  faint: "var(--label-2)",
  ash: "var(--key-sub)",
};
/** On the film a key without anything is a hole in it. */
const FILM: Ink = {
  key: "#0b0b0d",
  edge: "none",
  hole: "rgb(11 11 13 / 0.72)",
  legend: "#fff",
  faint: "rgb(255 255 255 / 0.7)",
  ash: "#b0b0b9",
};

const SIZES: { id: string; label: string; test: (keys: number) => boolean }[] =
  [
    { id: "34", label: "34", test: (keys) => keys === 34 },
    { id: "36", label: "36", test: (keys) => keys === 36 },
    { id: "42", label: "42", test: (keys) => keys === 42 || keys === 41 },
    { id: "60", label: "44 to 60", test: (keys) => keys > 42 && keys <= 60 },
    { id: "80", label: "More", test: (keys) => keys > 60 },
  ];
const LETTERS = [
  { id: "QWERTY", label: "QWERTY" },
  { id: "Colemak-DH", label: "Colemak-DH" },
  { id: "", label: "Other letters" },
];
const TRAITS: { id: Trait; label: string }[] = [
  { id: "holds", label: "Home row holds" },
  { id: "combos", label: "Combos" },
  { id: "sticky", label: "Sticky keys" },
  { id: "mouse", label: "Mouse" },
];

const keysOf = ({ layers }: Layout) => layers[0][1].split(" ").length;
const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * How other people set up their keyboards. A list of names on one side, on the other a
 * piece of the film with one name on it. No cards, no pictures of people, no hearts:
 * what there is to see is what they have on their keys.
 */
export function Gallery({
  keyboard,
  start,
  onClose,
  onOpened,
  onUse,
}: {
  /** The one that is connected. */
  keyboard?: { name: string; count: number };
  /** Whose layout to begin with. */
  start?: string;
  onClose: () => void;
  onOpened?: (by: string | undefined) => void;
  onUse: (opened: Opened) => void;
}) {
  const [all, setAll] = useState<Collection>();
  const [query, setQuery] = useState("");
  const [size, setSize] = useState<string>();
  const [letters, setLetters] = useState<string>();
  const [traits, setTraits] = useState<ReadonlySet<Trait>>(new Set());
  const [pointed, setPointed] = useState<Layout>();
  const [open, setOpen] = useState<Layout>();
  /** The list scrolls, or all of it where one is above the other. */
  const page = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const place = useRef(0);
  const wasOpen = useRef<Layout>();

  useEffect(() => {
    let isHere = true;
    void loadLayouts().then((found) => {
      if (!isHere) return;
      setAll(found);
      const theirs =
        start &&
        found.layouts.find(
          ({ by }) => by.toLowerCase() === start.toLowerCase(),
        );
      if (!theirs) return;
      wasOpen.current = theirs;
      setPointed(theirs);
      setOpen(theirs);
    });
    return () => {
      isHere = false;
    };
    // Only the first time. After that the person goes where they like.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const list = (all?.layouts ?? []).filter((layout) => {
      const { by, has, layers, letters: order, repo } = layout;
      const count = keysOf(layout);
      const text =
        `${by} ${repo} ${order} ${count} ${layers.map(([name]) => name).join(" ")}`.toLowerCase();
      return (
        words.every((word) => text.includes(word)) &&
        (!size || SIZES.find(({ id }) => id === size)?.test(count)) &&
        (letters === undefined ||
          (letters
            ? order === letters
            : !["QWERTY", "Colemak-DH"].includes(order))) &&
        [...traits].every((trait) => has.includes(trait))
      );
    });
    if (!keyboard) return list;
    // What was made for a keyboard like yours comes first.
    const far = (layout: Layout) => Math.abs(keysOf(layout) - keyboard.count);
    return [...list].sort((left, right) => far(left) - far(right));
  }, [all, keyboard, letters, query, size, traits]);

  const show = (next: Layout | undefined) => {
    if (next) {
      place.current = Math.max(
        page.current?.scrollTop ?? 0,
        scroller.current?.scrollTop ?? 0,
      );
      setPointed(next);
    }
    setOpen(next);
    onOpened?.(next?.by);
  };
  useLayoutEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    for (const { current } of [page, scroller]) {
      if (current) current.scrollTop = open ? 0 : place.current;
    }
    // The keyboard goes on where it was.
    page.current
      ?.querySelector<HTMLElement>(open ? ".g-back" : "[data-pointed]")
      ?.focus({ preventScroll: true });
  }, [open]);

  const back = useRef<() => void>();
  back.current = () => {
    if (open) show(undefined);
    else if (query) setQuery("");
    else onClose();
  };
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      back.current?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const shown = open ?? pointed;
  const later = useDeferredValue(shown);
  const opened = useMemo(
    () => (later && all ? openLayout(later, all.blocks) : undefined),
    [all, later],
  );
  const flip = (trait: Trait) => {
    const next = new Set(traits);
    if (!next.delete(trait)) next.add(trait);
    setTraits(next);
  };

  return (
    <section ref={page} className="gallery" aria-label="Layouts">
      <header>
        <Logo />
        <Button onClick={onClose}>Close</Button>
      </header>

      <div className="g-side">
        {open ? (
          <>
            <div className="g-tools">
              <Button
                kind="tinted"
                className="g-back"
                onClick={() => show(undefined)}
              >
                <ArrowLeft size={18} aria-hidden="true" />
                All layouts
              </Button>
            </div>
            <div
              className="g-scroll"
              ref={scroller}
              role="region"
              aria-label="Layers"
              tabIndex={0}
            >
              {opened?.layout === open && <Layers opened={opened} />}
            </div>
          </>
        ) : (
          <>
            <div className="g-tools">
              <label className="input">
                <Search size={18} aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  placeholder="Name, layer, letters"
                  aria-label="Search"
                  onChange={({ target }) => setQuery(target.value)}
                />
                <span aria-live="polite">{all ? found.length : ""}</span>
              </label>
              <div className="g-filters">
                <Chips
                  label="Keys"
                  options={SIZES}
                  isOn={(id) => id === size}
                  onUse={(id) => setSize(id === size ? undefined : id)}
                />
                <Chips
                  label="Letters"
                  options={LETTERS}
                  isOn={(id) => id === letters}
                  onUse={(id) => setLetters(id === letters ? undefined : id)}
                />
                <Chips
                  label="With"
                  options={TRAITS}
                  isOn={(id) => traits.has(id as Trait)}
                  onUse={(id) => flip(id as Trait)}
                />
              </div>
            </div>
            <div className="g-scroll" ref={scroller}>
              <Names
                layouts={found}
                pointed={pointed}
                onPoint={setPointed}
                onOpen={show}
              />
              {all && found.length === 0 && (
                <div className="g-none">
                  <p>Nobody here has that.</p>
                  <Button
                    kind="tinted"
                    onClick={() => {
                      setQuery("");
                      setSize(undefined);
                      setLetters(undefined);
                      setTraits(new Set());
                    }}
                  >
                    Show all
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <Block
        isOpen={Boolean(open)}
        name={shown?.by}
        picture={
          opened &&
          shown &&
          !open && <Picture opened={opened} index={0} ink={FILM} />
        }
      >
        {open
          ? opened?.layout === open && (
              <Facts opened={opened} keyboard={keyboard} onUse={onUse} />
            )
          : !shown && (
              <Way
                icon={<Plus size={22} aria-hidden="true" />}
                title="Add yours"
                href={ADD}
                isAway
              />
            )}
      </Block>
    </section>
  );
}

function Chips({
  label,
  options,
  isOn,
  onUse,
}: {
  label: string;
  options: readonly { id: string; label: string }[];
  isOn: (id: string) => boolean;
  onUse: (id: string) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      {options.map(({ id, label: name }) => (
        <button
          key={id}
          type="button"
          className="chip"
          aria-pressed={isOn(id)}
          onClick={() => onUse(id)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

function Names({
  layouts,
  pointed,
  onPoint,
  onOpen,
}: {
  layouts: readonly Layout[];
  pointed?: Layout;
  onPoint: (layout: Layout) => void;
  onOpen: (layout: Layout) => void;
}) {
  const current = pointed && layouts.includes(pointed) ? pointed : layouts[0];
  /** One stop for Tab, the arrows go through the names. */
  const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[
      event.key
    ];
    if (!step) return;
    event.preventDefault();
    const at = layouts.indexOf(current);
    const next = Math.max(0, Math.min(layouts.length - 1, at + step));
    event.currentTarget.querySelectorAll<HTMLElement>("button")[next]?.focus();
  };
  return (
    <ol className="g-names" onKeyDown={onKeyDown}>
      {layouts.map((layout) => (
        <li key={`${layout.repo} ${layout.file}`}>
          <button
            type="button"
            tabIndex={layout === current ? 0 : -1}
            data-pointed={layout === pointed ? "" : undefined}
            onPointerEnter={({ pointerType }) => {
              if (pointerType !== "touch") onPoint(layout);
            }}
            onFocus={() => onPoint(layout)}
            onClick={() => onOpen(layout)}
          >
            <b>{layout.by}</b>
            <span>{layout.letters || "Own letters"}</span>
            <span>{plural(keysOf(layout), "key")}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** A piece of the film, as on the start screen, with one name on it. */
function Block({
  name,
  isOpen,
  picture,
  children,
}: {
  name?: string;
  isOpen: boolean;
  /** Its keys are black, so the film around them can stay bright. */
  picture: ReactNode;
  children: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const state = useRef<SplitState>({ sides: [], isWhole: true });
  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    state.current.sides = [top.current, bottom.current];
    return drawSplit(element, state.current);
  }, []);
  // It gets dark where something is written, also when nothing else moves.
  useEffect(() => film.wake(), [children, name]);
  return (
    <div className="g-block split" data-open={isOpen ? "" : undefined}>
      <canvas ref={canvas} aria-hidden="true" />
      <div ref={top} className="g-title">
        {name ? <Fit>{name}</Fit> : <h1>How others set up their keyboards</h1>}
      </div>
      {picture}
      <div ref={bottom} className="g-rest">
        {children}
      </div>
    </div>
  );
}

function Picture({
  opened,
  index,
  ink,
  onPoint,
}: {
  opened: Opened;
  index: number;
  ink: Ink;
  onPoint?: (position: number | undefined) => void;
}) {
  const shape = useMemo(
    () => fitShape(boardShape(opened.physical)),
    [opened.physical],
  );
  const keys = useMemo(() => viewsOf(opened, index), [index, opened]);
  const { height, width, x, y } = shape.bounds;
  return (
    <svg
      className="g-board"
      viewBox={`${x} ${y} ${width} ${height}`}
      role="img"
      aria-label={`${opened.layout.layers[index][0]}: ${keys
        .map(({ view }) => view.main)
        .filter(Boolean)
        .join(" ")}`}
    >
      <DrawnBoard
        shape={shape}
        keys={keys}
        ink={ink}
        isSmall
        onPoint={onPoint}
      />
    </svg>
  );
}

function Layers({ opened }: { opened: Opened }) {
  return (
    <ol className="g-layers">
      {opened.keymap.layers.map(({ id }) => (
        <LayerRow key={id} opened={opened} index={id} />
      ))}
    </ol>
  );
}

function LayerRow({ opened, index }: { opened: Opened; index: number }) {
  const [key, setKey] = useState<number>();
  const { catalog, keymap } = opened;
  const layer = keymap.layers[index];
  const view = key === undefined ? undefined : viewsOf(opened, index)[key].view;
  return (
    <li>
      <header>
        <h2>{layer.name || `Layer ${index}`}</h2>
        {/* What a key does in full, at one place and not on the keys. */}
        {view && key !== undefined && (
          <p>
            {view.title}
            <code>
              {bindingText(layer.bindings[key], catalog, keymap.layers)}
            </code>
          </p>
        )}
      </header>
      <Picture opened={opened} index={index} ink={PAGE} onPoint={setKey} />
    </li>
  );
}

function Facts({
  opened,
  keyboard,
  onUse,
}: {
  opened: Opened;
  keyboard?: { name: string };
  onUse: (opened: Opened) => void;
}) {
  const { layout, physical } = opened;
  const { combos, layers, letters, licence, repo, whose } = layout;
  const facts = [
    letters || "Own letters",
    plural(physical.keys.length, "key"),
    plural(layers.length, "layer"),
    combos > 0 && plural(combos, "combo"),
  ].filter(Boolean);
  return (
    <>
      <ul className="g-facts">
        {facts.map((fact) => (
          <li key={String(fact)}>{fact}</li>
        ))}
      </ul>
      <Way
        isMain
        icon={<Keyboard size={22} aria-hidden="true" />}
        title={keyboard ? `Put it on ${keyboard.name}` : "Open in Studio"}
        onUse={() => onUse(opened)}
      />
      <Way
        icon={<Code size={22} aria-hidden="true" />}
        title={repo}
        text={[licence, whose].filter(Boolean).join(" ")}
        href={linkTo(layout)}
        isAway
      />
    </>
  );
}
