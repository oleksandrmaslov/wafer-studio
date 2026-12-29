// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { Download } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { StudioModel } from "../useStudio";
import { BuildState, SaveToGitHub } from "../github/GitHub";
import { Button } from "../view/kit";

/**
 * From here into the keyboard. It is there as long as something waits, and the
 * last step is the one that people miss: what was saved before counts more than
 * a new file, until somebody says otherwise.
 */
export function NextFirmware({
  studio,
  waiting,
  onSent,
  onGitHub,
  onOpenFile,
  children,
}: {
  studio: StudioModel;
  /** What the next firmware brings, in words. Empty when nothing waits. */
  waiting: string[];
  onSent: () => void;
  onGitHub: () => void;
  onOpenFile: () => void;
  /** Only the new lines, for who wants to copy them. */
  children?: ReactNode;
}) {
  const { downloadKeymap, editor, firmware, github, newFirmware, own } = studio;
  const { build, commit, linked, other, pending } = github;
  const isOnGitHub = Boolean(linked?.repo.canWrite && !linked.blocked);
  const [isSure, setSure] = useState(false);
  const { isThere, isSent, keepSaved, use } = newFirmware;

  if (isThere) {
    return (
      <section className="w-build" aria-label="The new firmware">
        <h4>Your new firmware is there</h4>
        <p>
          The keyboard still uses the keys that were saved before. Let the
          keymap of the new firmware count: it has the same keys, and what is
          new works on them.
        </p>
        <Button
          kind="fill"
          size="m"
          disabled={editor.isBusy}
          onClick={() => void use()}
        >
          Use the new keymap
        </Button>
        <Button kind="tinted" size="m" onClick={keepSaved}>
          Keep the saved keys
        </Button>
      </section>
    );
  }
  if (waiting.length === 0) return null;
  const isBlind =
    firmware.state === "silent" && !own.head && (!linked || linked.blocked);
  return (
    <section className="w-build" aria-label="Your next firmware">
      <h4>For your next firmware</h4>
      <p className="w-waiting">{waiting.join(", ")}</p>
      <ol>
        <li>
          <span>
            {isOnGitHub
              ? commit && pending.length === 0
                ? "Saved to GitHub."
                : "Save it to GitHub. Your keys as they are now go with it."
              : "Download the files. Your keys as they are now are in them as well."}
          </span>
          {isOnGitHub &&
            (other ? (
              <Button kind="fill" size="m" onClick={onGitHub}>
                Compare with GitHub first
              </Button>
            ) : (
              (pending.length > 0 || !commit) && (
                <SaveToGitHub github={github} />
              )
            ))}
          {isBlind && (
            <div className="w-care">
              <span>
                Do you have combos or macros of your own? This keyboard does not
                tell, so open your .keymap first. Without it they would be gone.
              </span>
              <Button kind="tinted" onClick={onOpenFile}>
                Open your .keymap
              </Button>
            </div>
          )}
          <Button
            kind={isSent || isOnGitHub ? "tinted" : "fill"}
            size="m"
            onClick={() => {
              downloadKeymap();
              onSent();
            }}
          >
            <Download size={18} aria-hidden="true" />
            Download
          </Button>
          {children}
        </li>
        <li>
          {isOnGitHub ? (
            commit && pending.length === 0 ? (
              <BuildState build={build} />
            ) : (
              <span>
                GitHub builds the firmware, and you flash it as always.
              </span>
            )
          ) : (
            <span>
              Put them into the <code>config</code> folder of your zmk-config on
              GitHub. It builds the firmware, and you flash it as always.{" "}
              <button type="button" className="link" onClick={onGitHub}>
                Studio can do this for you
              </button>
            </span>
          )}
        </li>
        <li>
          <span>
            Connect the keyboard here again.{" "}
            {firmware.state === "telling"
              ? "Studio sees the new firmware and asks whose keys count."
              : "Studio sees the new firmware if something new is in it that keys can use. If it does not, tell it."}
          </span>
          {firmware.state !== "telling" &&
            isSent &&
            (isSure ? (
              <div className="w-care">
                <span>
                  This removes what is saved on the keyboard, so that the keymap
                  of its firmware counts. A version of now stays under Changes.
                </span>
                <Button
                  kind="fill"
                  disabled={editor.isBusy}
                  onClick={() => void use()}
                >
                  Use the new keymap
                </Button>
              </div>
            ) : (
              <Button kind="tinted" size="m" onClick={() => setSure(true)}>
                It is flashed
              </Button>
            ))}
        </li>
      </ol>
    </section>
  );
}
