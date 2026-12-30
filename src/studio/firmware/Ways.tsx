// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ArrowLeft, ChevronRight, FileCode2 } from "lucide-react";
import type { StudioModel } from "../useStudio";
import { Button } from "../view/kit";
import { Gesture } from "../workshop/gestures";
import { atOnce, WITH_FIRMWARE } from "./ways";
import "./firmware.css";

export const PROTOCOL =
  "https://github.com/oleksandrmaslov/wafer-studio/tree/main/protocol";

/** Quiet, because most people need it once. */
export function WaysRow({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="gh-card" onClick={onOpen}>
      <FileCode2 size={20} aria-hidden="true" />
      <span>
        <b>Save or new firmware?</b>
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

const List = ({ names }: { names: readonly string[] }) => (
  <ul className="ways-list">
    {names.map((name) => (
      <li key={name}>{name}</li>
    ))}
  </ul>
);

/** The whole list, for the keyboard that is connected. */
export function WhatGoesWhere({
  studio,
  onBack,
}: {
  studio: StudioModel;
  onBack: () => void;
}) {
  const { firmware, keymap } = studio;
  return (
    <>
      <header className="head has-back">
        <Button square aria-label="Back" title="Back" onClick={onBack}>
          <ArrowLeft size={18} aria-hidden="true" />
        </Button>
        <div>
          <b>Save or new firmware?</b>
        </div>
      </header>
      <div className="scroll">
        <section>
          <h3>Save is enough for</h3>
          <List names={atOnce(keymap?.availableLayers ?? 0)} />
        </section>
        <section>
          <h3>A new firmware is needed for</h3>
          <List names={WITH_FIRMWARE} />
        </section>
        <section>
          <h3>What Studio can see</h3>
          <p className="ways-note">
            {firmware.state === "telling"
              ? "Everything, because this keyboard carries its own .keymap."
              : "Keys and layers. Open your .keymap to see combos, macros and timing too."}
          </p>
          {firmware.state !== "telling" && (
            <p className="ways-note">
              <a href={PROTOCOL} target="_blank" rel="noreferrer">
                Add the module that makes the keyboard tell them
              </a>
            </p>
          )}
        </section>
      </div>
    </>
  );
}

/** What nobody could see so far: it is in the firmware, not on a key. */
export function InTheFirmware({
  studio,
  onOpenFile,
}: {
  studio: StudioModel;
  onOpenFile: () => void;
}) {
  const { github, firmware, found, newFirmware, own, setCodeOpen } = studio;
  if (firmware.state === "telling") {
    const { differs } = newFirmware;
    return (
      <section className="in-firmware">
        <h3>In this firmware</h3>
        {found.length > 0 ? (
          <ul className="in-firmware-list">
            {found.map(({ gesture, id, name, say }) => (
              <li key={id}>
                <Gesture kind={gesture} />
                <span>
                  {name}
                  <small>{say}</small>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ways-note">Keys and layers, nothing else so far.</p>
        )}
        <Button kind="tinted" onClick={() => setCodeOpen(true)}>
          Show its .keymap
        </Button>
        {differs !== undefined && differs > 0 && (
          <p className="ways-note">
            {differs} {differs === 1 ? "key differs" : "keys differ"} on the
            keyboard, because you saved here since.
          </p>
        )}
      </section>
    );
  }
  // With the config from GitHub there is nothing left to ask for.
  const isKnown = github.linked && !github.linked.blocked;
  if (firmware.state === "asking" || own.head || isKnown) return null;
  return (
    <section className="in-firmware">
      <h3>In this firmware</h3>
      <p className="ways-note">
        Combos, macros and timing are not visible yet. Open your .keymap to see
        and keep them.
      </p>
      <Button kind="tinted" onClick={onOpenFile}>
        Open your .keymap
      </Button>
    </section>
  );
}
