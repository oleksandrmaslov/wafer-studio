// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { Check, Copy, Download, Pencil, Undo2, X } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { keymapWith, type useAssistant } from "../assistant/useAssistant";
import { download } from "../download";
import { Film } from "../light/Film";
import { guessRef, readBindingText, type Spot } from "../model/keymapFile";
import type { StudioModel } from "../useStudio";
import { Button } from "../view/kit";
import { diffLines, type Row } from "./diff";
import { nameIn } from "./later";
import { piecesOf } from "./tokens";
import "./code.css";

type FileId = "keymap" | "conf";

/**
 * The files of the keyboard, as they are right now. What is proposed stands in
 * them already, marked, while the board above shows what it does. A key in the
 * code is the key on the board: point at one and both light up.
 */
export function CodeView({
  studio,
  assistant,
}: {
  studio: StudioModel;
  assistant: ReturnType<typeof useAssistant>;
}) {
  const { filesOf, keymap, own, preview, setCodeOpen, shownKeymap } = studio;
  const { leave, proposal, run, take } = assistant;
  const waiting = proposal?.state === "waiting" ? proposal : undefined;
  const [chosen, setChosen] = useState<FileId>();
  const [draft, setDraft] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [isCopied, setCopied] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  const now = useMemo(
    () => keymap && filesOf(keymap, own),
    [filesOf, keymap, own],
  );
  const next = useMemo(() => {
    if (!keymap || !now) return undefined;
    if (waiting) {
      const after = keymapWith(studio, waiting);
      return after && filesOf(after, waiting.code?.own ?? own);
    }
    return preview && shownKeymap ? filesOf(shownKeymap, own) : now;
    // Only what the files are made of.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filesOf, keymap, now, own, preview, shownKeymap, waiting]);

  const rows = useMemo(() => {
    const all = {} as Record<FileId, Row[]>;
    for (const id of ["keymap", "conf"] as const) {
      all[id] = diffLines(now?.[id].text ?? "", next?.[id].text ?? "");
    }
    return all;
  }, [next, now]);
  const changedIn = (id: FileId) =>
    rows[id].some(({ kind }) => kind !== "same");
  const file: FileId =
    chosen ?? (!changedIn("keymap") && changedIn("conf") ? "conf" : "keymap");
  const added = rows[file].filter(({ kind }) => kind === "add").length;
  const gone = rows[file].filter(({ kind }) => kind === "del").length;

  // A new proposal: go to where it begins.
  const newest = waiting?.id ?? preview?.label;
  useEffect(() => setChosen(undefined), [newest]);
  useLayoutEffect(() => {
    const box = scroller.current;
    const first = box?.querySelector<HTMLElement>(
      '[data-kind="add"], [data-kind="del"]',
    );
    if (box && first) box.scrollTop = first.offsetTop - 60;
  }, [newest, file]);

  if (!now || !next) return null;
  const { name, spots, text } = next[file];

  const show = async (source: string) => {
    const result = await run("write_code", {
      title: "Your own code",
      [file]: source,
    });
    setProblem(result.isError ? result.text : undefined);
    if (!result.isError) setDraft(undefined);
  };

  return (
    <section className="codeview" aria-label="Code">
      <header className="code-head">
        <div className="code-files" role="tablist" aria-label="Files">
          {(["keymap", "conf"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === file}
              onClick={() => {
                setChosen(id);
                setDraft(undefined);
                setProblem(undefined);
              }}
            >
              {next[id].name}
              {changedIn(id) && <i aria-label="changed" />}
            </button>
          ))}
        </div>
        {(added > 0 || gone > 0) && draft === undefined && (
          <span className="code-count">
            {[added > 0 && `${added} new`, gone > 0 && `${gone} gone`]
              .filter(Boolean)
              .join(", ")}
          </span>
        )}
        <div className="code-do">
          {draft !== undefined ? (
            <>
              <Button
                onClick={() => {
                  setDraft(undefined);
                  setProblem(undefined);
                }}
              >
                Cancel
              </Button>
              <Button kind="fill" onClick={() => void show(draft)}>
                Show on the board
              </Button>
            </>
          ) : waiting ? (
            <>
              <Button onClick={leave}>Leave it</Button>
              <Button
                kind="fill"
                className="code-take"
                onClick={() => void take().then(setProblem)}
              >
                <Film />
                <span>Take it</span>
              </Button>
            </>
          ) : (
            <>
              {studio.canUndoOwn && (
                <Button
                  square
                  aria-label="Undo the last code"
                  title="Undo the last code. The keys have their own undo"
                  onClick={studio.undoOwn}
                >
                  <Undo2 size={18} aria-hidden="true" />
                </Button>
              )}
              <Button
                square
                aria-label="Write in it"
                title="Write in it yourself"
                onClick={() => setDraft(text)}
              >
                <Pencil size={18} aria-hidden="true" />
              </Button>
              <Button
                square
                aria-label={`Copy ${name}`}
                title={isCopied ? "Copied" : "Copy"}
                onClick={() =>
                  void navigator.clipboard?.writeText(text).then(() => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1800);
                  })
                }
              >
                {isCopied ? (
                  <Check size={18} aria-hidden="true" />
                ) : (
                  <Copy size={18} aria-hidden="true" />
                )}
              </Button>
              <Button
                square
                aria-label="Download the files"
                title="Download"
                onClick={() => {
                  download(next.keymap.name, next.keymap.text);
                  if (next.conf.text) download(next.conf.name, next.conf.text);
                }}
              >
                <Download size={18} aria-hidden="true" />
              </Button>
            </>
          )}
          <Button
            square
            aria-label="Close the code"
            title="Close"
            onClick={() => setCodeOpen(false)}
          >
            <X size={18} aria-hidden="true" />
          </Button>
        </div>
      </header>

      {problem && (
        <p className="code-problem" role="alert">
          {problem}
        </p>
      )}
      {draft !== undefined ? (
        <textarea
          className="code-draft"
          aria-label={name}
          value={draft}
          spellCheck={false}
          autoCapitalize="off"
          wrap="off"
          autoFocus
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => event.stopPropagation()}
        />
      ) : text || gone > 0 ? (
        <Lines
          ref_={scroller}
          key={file}
          rows={rows[file]}
          spots={spots}
          studio={studio}
          isNew={Boolean(waiting)}
        />
      ) : (
        <p className="code-none">
          Nothing in it. Lines that a macro, a knob or the mouse needs come
          here.
        </p>
      )}
      {!waiting && draft === undefined && <Next studio={studio} />}
    </section>
  );
}

function Lines({
  ref_,
  rows,
  spots,
  studio,
  isNew,
}: {
  ref_: React.RefObject<HTMLDivElement>;
  rows: Row[];
  spots: Spot[];
  studio: StudioModel;
  isNew: boolean;
}) {
  const { at, pick, selected, setLayerIndex } = studio;
  const byLine = useMemo(() => {
    const lines = new Map<number, Spot[]>();
    for (const spot of spots) {
      const list = lines.get(spot.line) ?? [];
      lines.set(
        spot.line,
        [...list, spot].sort((a, b) => a.from - b.from),
      );
    }
    return lines;
  }, [spots]);

  // Point at a key on the board and it lights up here, and the other way round.
  useEffect(() => {
    const box = ref_.current;
    const board = document.querySelector(".v-lab .board");
    if (!box || !board) return undefined;
    const mark = (spot: string | undefined) => {
      box
        .querySelectorAll("[data-over]")
        .forEach((entry) => entry.removeAttribute("data-over"));
      board
        .querySelectorAll("[data-over]")
        .forEach((entry) => entry.removeAttribute("data-over"));
      if (!spot) return;
      const [layer, key] = spot.split(":");
      box.querySelector(`[data-spot="${spot}"]`)?.setAttribute("data-over", "");
      if (Number(layer) === at) {
        board
          .querySelector(`[data-key="${key}"]`)
          ?.setAttribute("data-over", "");
      }
    };
    const fromBoard = (event: Event) => {
      const key = (event.target as Element).closest<HTMLElement>("[data-key]");
      mark(key ? `${at}:${key.dataset.key}` : undefined);
    };
    const fromCode = (event: Event) =>
      mark(
        (event.target as Element).closest<HTMLElement>("[data-spot]")?.dataset
          .spot,
      );
    const clear = () => mark(undefined);
    board.addEventListener("pointerover", fromBoard);
    board.addEventListener("pointerleave", clear);
    box.addEventListener("pointerover", fromCode);
    box.addEventListener("pointerleave", clear);
    return () => {
      clear();
      board.removeEventListener("pointerover", fromBoard);
      board.removeEventListener("pointerleave", clear);
      box.removeEventListener("pointerover", fromCode);
      box.removeEventListener("pointerleave", clear);
    };
  }, [at, ref_, rows]);

  let count = 0;
  return (
    <div
      className="code-lines"
      ref={ref_}
      tabIndex={0}
      role="group"
      aria-label="Lines"
    >
      {rows.map((row, index) => {
        const isFirst = row.kind === "add" && rows[index - 1]?.kind !== "add";
        let length = 0;
        if (isFirst) {
          while (rows[index + length]?.kind === "add") length += 1;
        }
        if (row.kind === "add") count += 1;
        const cells = row.line === undefined ? undefined : byLine.get(row.line);
        return (
          <div
            key={index}
            className="code-line"
            data-kind={row.kind}
            data-typed={isNew && row.kind === "add" ? "" : undefined}
            style={
              row.kind === "add"
                ? ({ "--n": Math.min(count, 40) } as CSSProperties)
                : undefined
            }
          >
            {isFirst && (
              <span
                className="code-bar"
                style={{ height: `${length * 100}%` }}
                aria-hidden="true"
              >
                <Film free />
              </span>
            )}
            <span className="code-number" aria-hidden="true">
              {row.kind === "del" ? "−" : (row.line ?? 0) + 1}
            </span>
            <code>
              {cells ? (
                cells.map((spot, place) => (
                  <span key={spot.key}>
                    {place > 0 && " ".repeat(spot.from - cells[place - 1].to)}
                    <span
                      className="code-key"
                      data-spot={`${spot.layer}:${spot.key}`}
                      data-chosen={
                        spot.layer === at && selected.has(spot.key)
                          ? ""
                          : undefined
                      }
                      onClick={() => {
                        setLayerIndex(spot.layer);
                        pick([spot.key], spot.key);
                      }}
                    >
                      <Pieces text={row.text.slice(spot.from, spot.to)} />
                    </span>
                  </span>
                ))
              ) : (
                <Pieces text={row.text} />
              )}
              {row.text === "" && " "}
            </code>
          </div>
        );
      })}
    </div>
  );
}

const Pieces = ({ text }: { text: string }) => (
  <>
    {piecesOf(text).map(({ text: part, tone }, index) =>
      tone ? (
        <span key={index} data-tone={tone}>
          {part}
        </span>
      ) : (
        part
      ),
    )}
  </>
);

/** What is left to do, when some of it is only in the file. */
function Next({ studio }: { studio: StudioModel }) {
  const { catalog, editor, keymap, own, setOwn } = studio;
  const ready = useMemo(() => {
    if (!keymap) return [];
    return own.later.flatMap((entry) => {
      const ref = /^&(\w+)/.exec(entry.text)?.[1] ?? "";
      const named = entry.text.replace(
        /^&\w+/,
        `&${guessRef(nameIn(own.head, ref))}`,
      );
      const binding =
        readBindingText(entry.text, keymap, catalog) ??
        readBindingText(named, keymap, catalog);
      return binding && !editor.refusal(binding) ? [{ ...entry, binding }] : [];
    });
  }, [catalog, editor, keymap, own.head, own.later]);

  if (ready.length > 0) {
    return (
      <footer className="code-next">
        <p>
          Your new firmware is there. {ready.length}{" "}
          {ready.length === 1 ? "key" : "keys"} can have what you wrote for
          them.
        </p>
        <Button
          kind="tinted"
          onClick={() => {
            const changes = new Map<
              number,
              Map<number, (typeof ready)[0]["binding"]>
            >();
            for (const { binding, key, layerId } of ready) {
              const keys = changes.get(layerId) ?? new Map();
              changes.set(layerId, keys.set(key, binding));
            }
            editor.write("What was waiting for the firmware", changes);
            setOwn({
              ...own,
              later: own.later.filter(
                ({ key, layerId }) =>
                  !ready.some(
                    (entry) => entry.key === key && entry.layerId === layerId,
                  ),
              ),
            });
          }}
        >
          Put them on the keys
        </Button>
      </footer>
    );
  }
  if (!own.head && !own.conf && own.later.length === 0) return null;
  return (
    <footer className="code-next">
      <p>
        Some of this works after your next firmware build. Put the files into
        the config folder of your zmk-config on GitHub, it builds the firmware.
      </p>
      <Button
        kind="tinted"
        onClick={() => {
          if (keymap) studio.downloadKeymap();
        }}
      >
        Download the files
      </Button>
    </footer>
  );
}
