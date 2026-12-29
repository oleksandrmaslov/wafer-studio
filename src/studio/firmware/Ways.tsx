// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ArrowLeft, Cable, FileCode2 } from "lucide-react";
import type { StudioModel } from "../useStudio";
import { Button } from "../view/kit";
import { Gesture } from "../workshop/gestures";
import { atOnce, WITH_FIRMWARE, type Way } from "./ways";
import "./firmware.css";

export const PROTOCOL =
  "https://github.com/oleksandrmaslov/wafer-studio/tree/main/protocol";

/** Two ways, side by side, so that nobody has to find out by trying. */
export function TwoWays({ onMore }: { onMore: () => void }) {
  return (
    <section className="ways" aria-label="Two ways onto your keyboard">
      <div>
        <Cable size={20} aria-hidden="true" />
        <b>Save</b>
        <p>Keys, holds and layers. They are on the keyboard at once.</p>
      </div>
      <div>
        <FileCode2 size={20} aria-hidden="true" />
        <b>Firmware</b>
        <p>All of ZMK, in your .keymap. You build it once and flash it.</p>
      </div>
      <Button kind="tinted" onClick={onMore}>
        See what goes where
      </Button>
    </section>
  );
}

const List = ({ ways }: { ways: readonly Way[] }) => (
  <ul className="ways-list">
    {ways.map(({ say, title }) => (
      <li key={title}>
        <b>{title}</b>
        <span>{say}</span>
      </li>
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
          <b>What goes where</b>
          <span>On {studio.connection.device?.name ?? "this keyboard"}</span>
        </div>
      </header>
      <div className="scroll">
        <section>
          <h3>At once, with Save</h3>
          <List ways={atOnce(keymap?.availableLayers ?? 0)} />
        </section>
        <section>
          <h3>With a new firmware</h3>
          <List ways={WITH_FIRMWARE} />
        </section>
        <section>
          <h3>What Studio can see</h3>
          <p className="ways-note">
            {firmware.state === "telling"
              ? "Everything. This keyboard carries its own .keymap, so its combos, macros and timing are here too, and the board follows the layer you hold."
              : "Its keys and layers. ZMK does not tell Studio about combos, macros and timing. Open your .keymap here and Studio keeps them with it."}
          </p>
          {firmware.state !== "telling" && (
            <p className="ways-note">
              With one more module in the firmware the keyboard tells them
              itself.{" "}
              <a href={PROTOCOL} target="_blank" rel="noreferrer">
                How to add it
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
            {differs} {differs === 1 ? "key is" : "keys are"} different on the
            keyboard now. You saved {differs === 1 ? "it" : "them"} here since,
            and what is saved counts.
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
        The keyboard only tells its keys and layers. If your .keymap has combos,
        macros or timing, open it, and they stay in what you build here.
      </p>
      <Button kind="tinted" onClick={onOpenFile}>
        Open your .keymap
      </Button>
    </section>
  );
}
