// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { LockKeyhole } from "lucide-react";
import type { StudioModel } from "../useStudio";
import { Button } from "./kit";
import { CodeLines } from "./Values";

/** ZMK lets nobody change a keyboard until a key on it says so. */
export function Locked({ studio }: { studio: StudioModel }) {
  const { connection, unlockAt } = studio;
  return (
    <>
      <header className="head">
        <div>
          <b>{connection.device?.name ?? "Keyboard"}</b>
          <span>Locked</span>
        </div>
        <Button kind="tinted" onClick={connection.disconnect}>
          Disconnect
        </Button>
      </header>
      <div className="scroll locked" role="status">
        <LockKeyhole size={28} strokeWidth={1.6} aria-hidden="true" />
        <h2>Press the unlock key on your keyboard</h2>
        <p>
          {unlockAt
            ? unlockAt.via.size > 0
              ? "It is the bright one. Hold the key with the ring first."
              : "It is the bright one."
            : "Often it is on an upper layer, or two keys together."}
        </p>
        <section className="need">
          <p>
            No unlock key yet? Put this on a key in your .keymap and build the
            firmware.
          </p>
          <CodeLines lines={["&studio_unlock"]} />
        </section>
      </div>
    </>
  );
}
