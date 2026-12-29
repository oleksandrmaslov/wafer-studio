// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useEffect } from "react";
import type { StudioModel } from "../useStudio";
import { Button } from "./kit";

/**
 * Says something only when there is something to say: what you have to do next
 * while a key waits for you, what happened, and what went wrong. It lies over
 * the empty part under the keyboard and never over a key.
 */
export function Snackbar({
  studio,
  picking,
}: {
  studio: StudioModel;
  /** Another part of the app waits for keys, and has its own way to end it. */
  picking?: string;
}) {
  const {
    editor,
    listening,
    placing,
    said,
    setListening,
    setPlacing,
    setSaid,
    target,
  } = studio;
  const isMessage =
    Boolean(said) && !editor.problem && !placing && !listening && !picking;

  useEffect(() => {
    if (!isMessage) return;
    const timer = window.setTimeout(() => setSaid(undefined), 4500);
    return () => window.clearTimeout(timer);
  }, [isMessage, said, setSaid]);

  const now = editor.problem
    ? {
        text: editor.problem,
        look: true,
        way: { label: "Close", run: editor.clearProblem },
      }
    : picking
      ? { text: picking }
      : placing
        ? {
            text: [`Click a key for ${placing.label}.`, placing.note]
              .filter(Boolean)
              .join(" "),
            way: {
              label: placing.once ? "Cancel" : "Done",
              run: () => setPlacing(undefined),
            },
          }
        : listening
          ? {
              text:
                listening === "all"
                  ? "Type the layer key by key. Ctrl and an arrow skip one."
                  : target === "hold"
                    ? "Press Shift, Ctrl or Alt."
                    : "Press the key it should be.",
              way: { label: "Stop", run: () => setListening(undefined) },
            }
          : said
            ? {
                text: said,
                way: /undo brings it back/i.test(said)
                  ? {
                      label: "Undo",
                      run: () => {
                        editor.undo();
                        setSaid(undefined);
                      },
                    }
                  : undefined,
              }
            : undefined;

  return (
    <div
      className="snack-place"
      role={editor.problem ? "alert" : "status"}
      aria-live="polite"
    >
      {now && (
        <div className="snackbar" key={now.text}>
          {"look" in now && now.look && <i className="look" />}
          <p>{now.text}</p>
          {"way" in now && now.way && (
            <Button kind="tinted" onClick={now.way.run}>
              {now.way.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
