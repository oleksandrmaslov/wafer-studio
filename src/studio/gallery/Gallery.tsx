// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { Search, Star } from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  byOf,
  idOf,
  keyOf,
  loadLayouts,
  nameOf,
  viewsOf,
  type Layout,
  type Opened,
  type Trait,
} from "../../layouts";
import { boardName } from "../../layouts/read/picture";
import type { Point } from "../light/motion";
import { bindingText } from "../model/keymapFile";
import type { StudioModel } from "../useStudio";
import { Choice } from "../view/Choice";
import { Button } from "../view/kit";
import { Logo } from "../view/Mark";
import { Add } from "./Add";
import { Back } from "./Back";
import { Block, Empty, Picture } from "./Block";
import { useAdaptScreen } from "./useAdaptScreen";
import { Facts } from "./Facts";
import { plural } from "./plural";
import { Fit } from "./Fit";
import { FILM, PAGE } from "./inks";
import { Over, type OverHandle } from "./Over";
import type { Plan } from "./useAdapt";
import { useContent } from "./useContent";
import "./gallery.css";

const SORTS = [
  { id: "popular", label: "Popular" },
  { id: "name", label: "A to Z" },
] as const;
type Sort = (typeof SORTS)[number]["id"];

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

type Use = (opened: Opened) => void;
type Take = (plan: Plan) => void;

/**
 * How other people set up their keyboards. A list of names on one side, on the other a
 * piece of the film with one name on it. No cards, no pictures of people, no hearts:
 * what there is to see is what they have on their keys.
 *
 * Without a keyboard it is a page. Over the editor it is a sheet, and there every layout
 * is one for the keyboard that is open.
 */
export function Gallery({
  studio,
  start,
  onClose,
  onOpened,
  onTake,
  onUse,
}: {
  /** With a keyboard. */
  studio?: StudioModel;
  /** Whose layout to begin with. */
  start?: string;
  onClose: () => void;
  onOpened?: (id: string | undefined) => void;
  onTake: Take;
  onUse: Use;
}) {
  const over = useRef<OverHandle>(null);
  const [sort, setSort] = useState<Sort>("popular");
  const [all, setAll] = useState<readonly Layout[]>();
  const [query, setQuery] = useState("");
  const [size, setSize] = useState<string>();
  const [letters, setLetters] = useState<string>();
  const [traits, setTraits] = useState<ReadonlySet<Trait>>(new Set());
  const [pointed, setPointed] = useState<Layout>();
  const [open, setOpen] = useState<Layout>();
  const [isAdding, setAdding] = useState(false);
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
      const wanted = start?.toLowerCase();
      const isWanted = (id: string) => id.toLowerCase() === wanted;
      const theirs =
        wanted &&
        (found.find((layout) => isWanted(idOf(layout, found))) ??
          found.find((layout) => isWanted(byOf(layout))));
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
    const list = (all ?? []).filter((layout) => {
      const { file, has, keys: count, layers, letters: order, repo } = layout;
      const text =
        `${nameOf(layout)} ${repo} ${boardName(file)} ${order} ${count} ${layers.join(" ")}`.toLowerCase();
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
    // They come in the order of their stars.
    return sort === "popular"
      ? list
      : [...list].sort((left, right) =>
          nameOf(left).localeCompare(nameOf(right)),
        );
  }, [all, letters, query, size, sort, traits]);

  const show = (next: Layout | undefined) => {
    if (next) {
      place.current = Math.max(
        page.current?.scrollTop ?? 0,
        scroller.current?.scrollTop ?? 0,
      );
      setPointed(next);
    }
    setOpen(next);
    onOpened?.(next && idOf(next, all ?? []));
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

  /** A sheet goes back to where it came from. */
  const leave = (then: () => void, to?: Point) =>
    over.current ? over.current.leave(then, to) : then();
  const close = () => leave(onClose);
  const back = useRef<() => void>();
  back.current = () => {
    if (isAdding) setAdding(false);
    else if (open) show(undefined);
    else if (query) setQuery("");
    else close();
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
  const { loaded, retry } = useContent(later);
  /** Of the one that is shown, not of the one before it. */
  const now = loaded?.layout === shown ? loaded : undefined;
  const opened = now?.opened;
  const flip = (trait: Trait) => {
    const next = new Set(traits);
    if (!next.delete(trait)) next.add(trait);
    setTraits(next);
  };

  const isSheet = Boolean(studio);
  const content = (
    <section
      ref={page}
      className="gallery"
      aria-label="Layouts"
      data-sheet={isSheet ? "" : undefined}
    >
      <header>
        {isSheet ? <h1>Layouts by other people</h1> : <Logo />}
        <div>
          {!isAdding && !open && (
            <Button onClick={() => setAdding(true)}>Add a layout</Button>
          )}
          <Button onClick={close}>Close</Button>
        </div>
      </header>
      {isAdding ? (
        <Add
          all={all ?? []}
          onBack={() => setAdding(false)}
          onShow={(layout) => {
            setAdding(false);
            show(layout);
          }}
        />
      ) : open && opened && studio ? (
        <Adapting
          key={keyOf(open)}
          studio={studio}
          opened={opened}
          onBack={() => show(undefined)}
          onTake={(plan) => leave(() => onTake(plan), boardOf())}
        />
      ) : open ? (
        <>
          <div className="g-side">
            <Back onUse={() => show(undefined)} />
            <div
              className="g-scroll"
              ref={scroller}
              role="region"
              aria-label="Layers"
              tabIndex={0}
            >
              {opened ? (
                <Layers opened={opened} />
              ) : (
                <Waiting trouble={now?.trouble} onRetry={retry} />
              )}
            </div>
          </div>
          <Block
            isOpen
            top={<Fit>{nameOf(open)}</Fit>}
            bottom={
              <Facts
                layout={open}
                onUse={opened && !studio ? () => onUse(opened) : undefined}
              />
            }
          />
        </>
      ) : (
        <>
          <div className="g-side">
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
              <Choice
                label="Order"
                options={SORTS}
                value={sort}
                onChange={(next) => {
                  setSort(next);
                  scroller.current?.scrollTo(0, 0);
                }}
              />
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
          </div>
          <Block
            top={
              pointed ? (
                <Fit>{nameOf(pointed)}</Fit>
              ) : (
                <h1>How others set up their keyboards</h1>
              )
            }
            middle={
              pointed &&
              (opened ? (
                <Picture opened={opened} index={0} ink={FILM} />
              ) : (
                <Empty layout={pointed} />
              ))
            }
            bottom={now?.trouble && <p>{now.trouble}</p>}
          />
        </>
      )}
    </section>
  );
  return isSheet ? (
    <Over ref={over} label="Layouts by other people" onClose={close}>
      {content}
    </Over>
  ) : (
    content
  );
}

/** The middle of the board behind the sheet. What is taken goes there. */
function boardOf(): Point | undefined {
  const box = document.querySelector(".board")?.getBoundingClientRect();
  return box && { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/** While it comes from GitHub, or when it does not. */
const Waiting = ({
  onRetry,
  trouble,
}: {
  onRetry: () => void;
  trouble?: string;
}) =>
  trouble ? (
    <div className="g-none" role="alert">
      <p>{trouble}</p>
      <Button kind="tinted" onClick={onRetry}>
        Try again
      </Button>
    </div>
  ) : (
    <p className="g-none" role="status">
      Reading the keymap…
    </p>
  );

/** One of them, on its way to the keyboard that is open. */
function Adapting({
  studio,
  opened,
  onBack,
  onTake,
}: {
  studio: StudioModel;
  opened: Opened;
  onBack: () => void;
  onTake: Take;
}) {
  const screen = useAdaptScreen(studio, opened, onTake);
  return (
    <>
      <div className="g-side g-plan">
        <Back onUse={onBack} />
        <div className="g-scroll">
          <h2>{nameOf(opened.layout)}</h2>
          {screen ? (
            screen.panel
          ) : (
            <p>
              Studio can&apos;t find the letters on your keyboard, so it does
              not know where these keys belong.
            </p>
          )}
        </div>
        {screen && <footer>{screen.foot}</footer>}
      </div>
      {screen ? (
        <Block
          isOpen
          top={screen.top}
          middle={screen.board}
          bottom={screen.lost}
        />
      ) : (
        <Block
          isOpen
          top={<Fit>{nameOf(opened.layout)}</Fit>}
          middle={<Picture opened={opened} index={0} ink={FILM} />}
        />
      )}
    </>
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
        <li key={keyOf(layout)}>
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
            <b>{nameOf(layout)}</b>
            <span>{layout.letters || "Own letters"}</span>
            <span>{plural(layout.keys, "key")}</span>
            <span title="Stars on GitHub">
              {layout.stars}
              <Star size={14} aria-hidden="true" />
            </span>
          </button>
        </li>
      ))}
    </ol>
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
