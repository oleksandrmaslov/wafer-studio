// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { Check, ChevronDown, Redo2, Search, Undo2 } from "lucide-react";
import type { StudioModel } from "../useStudio";
import { Film } from "../light/Film";
import { Button, Kbd } from "./kit";
import { visibleResults } from "./words";

const W_MARK = "M45 72V148A51 51 0 0 0 147 148V72M147 97A50 50 0 0 0 247 97V22";

export function Mark({ height = 20 }: { height?: number }) {
  return (
    <svg
      viewBox="19 21 256 206"
      width={(height * 256) / 206}
      height={height}
      aria-hidden="true"
    >
      <path d={W_MARK} fill="none" stroke="currentColor" strokeWidth="50" />
    </svg>
  );
}

export function Top({
  studio,
  onAsk,
}: {
  studio: StudioModel;
  onAsk: (wish: string) => void;
}) {
  const { bench, connection, editor, goTo, isReady, save, tryOut } = studio;
  const { changedCount, history, isBusy, onTrial, pending } = editor;
  const waits = changedCount > 0 || onTrial;
  const saveLabel = isBusy
    ? "Saving…"
    : changedCount > 0
      ? `Save ${changedCount} ${changedCount === 1 ? "key" : "keys"}`
      : onTrial
        ? "Save"
        : "All saved";

  return (
    <header className="top">
      <span className="mark">
        <Mark height={20} />
      </span>
      <Button
        className="name"
        disabled={!isReady}
        aria-expanded={bench === "keyboard"}
        title="Your computer, its language, and other keyboards"
        onClick={() => goTo(bench === "keyboard" ? "ready" : "keyboard")}
      >
        <span>{connection.device?.name ?? "Wafer Studio"}</span>
        {isReady && <ChevronDown size={16} aria-hidden="true" />}
      </Button>
      {isReady && <Find studio={studio} onAsk={onAsk} />}
      {isReady && (
        <Button
          kind="tinted"
          className="ask"
          aria-expanded={bench === "ask"}
          title="Say what you want, Claude or ChatGPT proposes it on the board"
          onClick={() => goTo(bench === "ask" ? "ready" : "ask")}
        >
          Ask
        </Button>
      )}
      {isReady && (
        <Button
          className="code-open"
          aria-pressed={studio.isCodeOpen}
          title="The .keymap behind the board"
          onClick={() => studio.setCodeOpen(!studio.isCodeOpen)}
        >
          Code
        </Button>
      )}
      {isReady && (
        <div className="top-end">
          <Button
            square
            aria-label="Undo"
            title={
              history.undoLabel
                ? `Undo ${history.undoLabel}`
                : "Nothing to undo"
            }
            disabled={!history.undoLabel}
            onClick={editor.undo}
          >
            <Undo2 size={18} aria-hidden="true" />
          </Button>
          <Button
            square
            aria-label="Redo"
            title={
              history.redoLabel
                ? `Redo ${history.redoLabel}`
                : "Nothing to redo"
            }
            disabled={!history.redoLabel}
            onClick={editor.redo}
          >
            <Redo2 size={18} aria-hidden="true" />
          </Button>
          <Button
            kind="tinted"
            disabled={pending.length === 0 || isBusy}
            title="The keyboard uses it at once and forgets it when you unplug it"
            onClick={tryOut}
          >
            Try
          </Button>
          <Button
            kind="fill"
            className="save"
            aria-label={saveLabel}
            data-state={isBusy ? "busy" : waits ? "waits" : "saved"}
            disabled={!waits || isBusy}
            title={
              waits
                ? "Store it on the keyboard for good"
                : "Everything is on the keyboard"
            }
            onClick={() => void save()}
          >
            {waits && !isBusy && <Film />}
            {isBusy && <i className="spinner" aria-hidden="true" />}
            {!waits && <Check size={16} aria-hidden="true" />}
            {/* A phone has room for the first word. */}
            <span key={saveLabel}>
              <span className="long">{saveLabel}</span>
              {waits && <span className="short">Save</span>}
            </span>
          </Button>
        </div>
      )}
      <span className="hidden" role="status">
        {isReady ? saveLabel : ""}
      </span>
    </header>
  );
}

function Find({
  studio,
  onAsk,
}: {
  studio: StudioModel;
  onAsk: (wish: string) => void;
}) {
  const {
    active,
    bench,
    findInput,
    goTo,
    query,
    runFound,
    setActive,
    setBench,
    setQuery,
  } = studio;
  const shown = visibleResults(studio);
  const isOpen = bench === "find";
  const at = Math.max(
    0,
    shown.findIndex(({ index }) => index === active),
  );

  return (
    <label className="input find">
      <Search size={16} aria-hidden="true" />
      <input
        ref={findInput}
        value={query}
        placeholder="Find a key"
        aria-label="Find a key or a command"
        role="combobox"
        aria-expanded={isOpen}
        aria-controls="found"
        aria-activedescendant={
          isOpen && shown.length > 0 ? `found-${shown[at].index}` : undefined
        }
        autoComplete="off"
        spellCheck={false}
        onFocus={() => {
          if (!isOpen) goTo("find");
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setBench("find");
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const next = shown[at + (event.key === "ArrowDown" ? 1 : -1)];
            if (next) setActive(next.index);
          } else if (event.key === "Enter") {
            event.preventDefault();
            if (shown[at]) runFound(shown[at].found);
            else if (query.trim()) {
              const wish = query;
              goTo("ask");
              onAsk(wish);
            }
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.blur();
            goTo("ready");
          }
        }}
      />
      {!isOpen && <Kbd>/</Kbd>}
    </label>
  );
}
