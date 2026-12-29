// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { Search } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { kb, legendForUsage, type Computer } from "../model/computer";
import type { Intent } from "../model/intent";
import {
  CHAPTERS,
  CHORDS,
  filterGroups,
  keyGroups,
  withChord,
  type Chapter,
  type Entry,
} from "./catalog";
import { Button, Kbd } from "./kit";
import { Pill } from "./Pill";

const keepFocus = (event: { preventDefault: () => void }) =>
  event.preventDefault();

export function Tile({
  entry,
  isOn,
  isPlaced,
  onUse,
  onCarry,
}: {
  entry: Entry;
  isOn: boolean;
  isPlaced?: boolean;
  onUse: () => void;
  onCarry?: (event: PointerEvent) => void;
}) {
  return (
    <button
      type="button"
      className="tile"
      data-span={entry.span}
      data-char={entry.char ? "" : undefined}
      aria-pressed={isOn}
      aria-label={entry.name}
      title={isPlaced ? `${entry.name}, already on your keyboard` : entry.name}
      // The board keeps the focus, so the arrow keys go on working.
      onMouseDown={keepFocus}
      onPointerDown={onCarry}
      onClick={onUse}
    >
      <span>{entry.text}</span>
      {entry.risky && <i className="look" title="Interrupts typing" />}
    </button>
  );
}

/** Everything that can be typed. Used wherever a behavior takes a key. */
export function KeyPicker({
  computer,
  usage,
  placed,
  anchor,
  listens,
  onListen,
  onUse,
  onCarry,
}: {
  computer: Computer;
  /** What is there now. */
  usage?: number;
  placed?: ReadonlySet<number>;
  /** Scrolls to the chosen tile again when this changes. */
  anchor: unknown;
  listens: boolean;
  onListen?: () => void;
  onUse: (usage: number) => void;
  onCarry?: (intent: Intent, event: PointerEvent) => void;
}) {
  const [query, setQuery] = useState("");
  const [mask, setMask] = useState(0);
  const [current, setCurrent] = useState<Chapter>("letters");
  const scroller = useRef<HTMLDivElement>(null);
  const all = useMemo(() => keyGroups(computer), [computer]);
  const groups = useMemo(() => filterGroups(all, query), [all, query]);

  const spy = () => {
    const box = scroller.current;
    if (!box) return;
    const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    const sections = [...box.querySelectorAll<HTMLElement>("[data-group]")];
    const passed = sections.filter(
      ({ offsetTop }) => offsetTop <= box.scrollTop + 8,
    );
    const last = atEnd && box.scrollTop > 0 ? sections.at(-1) : passed.at(-1);
    if (last) setCurrent(last.dataset.group as Chapter);
  };

  const jump = (id: Chapter) => {
    const box = scroller.current;
    const section = box?.querySelector<HTMLElement>(`[data-group="${id}"]`);
    if (!box || !section) return;
    box.scrollTo({ top: section.offsetTop });
    setCurrent(id);
  };

  // What the key does now is always in view, whichever key was chosen.
  useLayoutEffect(() => {
    const box = scroller.current;
    const tile = box?.querySelector<HTMLElement>(".tile[aria-pressed=true]");
    if (!box || !tile) return;
    const top =
      tile.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (top > 36 && top + tile.offsetHeight < box.clientHeight) return;
    const section = tile.closest<HTMLElement>("[data-group]");
    if (!section) return;
    box.scrollTop = section.offsetTop;
    const below =
      tile.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
    if (below > 0) box.scrollTop += below + 8;
  }, [anchor]);

  useEffect(spy, [groups, anchor]);

  const use = (entry: Entry) => {
    if (entry.intent.kind === "press") onUse(entry.intent.usage);
  };
  const first = groups[0]?.parts[0]?.entries[0];

  const tile = (plain: Entry) => {
    const entry = withChord(plain, mask, computer);
    const own = entry.intent.kind === "press" ? entry.intent.usage : undefined;
    return (
      <Tile
        key={plain.id}
        entry={entry}
        isOn={own !== undefined && own === usage}
        isPlaced={own !== undefined && placed?.has(own)}
        onUse={() => use(entry)}
        onCarry={onCarry && ((event) => onCarry(entry.intent, event))}
      />
    );
  };

  return (
    <>
      <div className="narrow">
        <label className="input filter">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder="Find"
            aria-label="Find something to type"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setQuery(event.target.value);
              if (scroller.current) scroller.current.scrollTop = 0;
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && first) {
                use(withChord(first, mask, computer));
                setQuery("");
              }
              if (event.key === "Escape") {
                event.stopPropagation();
                setQuery("");
                event.currentTarget.blur();
              }
            }}
          />
        </label>
        {onListen && (
          <Button
            kind="tinted"
            className="listen"
            data-live={listens ? "" : undefined}
            title="Press the key instead of looking for it"
            onMouseDown={keepFocus}
            onClick={onListen}
          >
            {listens ? "Press it now" : "Press a key"}
            {!listens && <Kbd>Enter</Kbd>}
          </Button>
        )}
      </div>
      <div className="narrow">
        <nav className="rail" aria-label="Kinds of keys">
          {CHAPTERS.filter(({ id }) =>
            all.some((group) => group.id === id),
          ).map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-current={(!query && id === current) || undefined}
              disabled={!groups.some((group) => group.id === id)}
              onMouseDown={keepFocus}
              onClick={() => jump(id)}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>
      <div
        className="scroll"
        data-chord={mask ? "" : undefined}
        ref={scroller}
        onScroll={spy}
      >
        <Pill
          chosen=".tile[aria-pressed=true]"
          now={`${usage} ${query} ${mask} ${computer.language} ${computer.system}`}
          accent
        />
        <div className="chords" role="group" aria-label="Together with">
          <span>Together with</span>
          {CHORDS.map((chord) => {
            const legend = legendForUsage(kb(chord.usage), computer);
            return (
              <button
                key={chord.id}
                type="button"
                className="chip"
                onMouseDown={keepFocus}
                aria-pressed={(mask & chord.mask) !== 0}
                aria-label={legend.name}
                title={`Whatever you pick is sent with ${legend.name}`}
                onClick={() => setMask(mask ^ chord.mask)}
              >
                {legend.text}
              </button>
            );
          })}
        </div>
        {groups.map(({ id, title, parts }) => (
          <section key={id} data-group={id} aria-label={title}>
            <h3>{title}</h3>
            {parts.map((part) => (
              <div key={part.title ?? ""}>
                {part.title && <h4>{part.title}</h4>}
                {part.lines ? (
                  <div
                    className="lines"
                    data-centred={part.lines.isCentred ? "" : undefined}
                    style={{ "--count": part.lines.count } as CSSProperties}
                  >
                    {part.lines.entries.map((line, index) => (
                      <div key={index} className="line">
                        {line.map(tile)}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid">{part.entries.map(tile)}</div>
                )}
              </div>
            ))}
          </section>
        ))}
        {groups.length === 0 && (
          <p className="none">Nothing here is called {query.trim()}.</p>
        )}
      </div>
    </>
  );
}
