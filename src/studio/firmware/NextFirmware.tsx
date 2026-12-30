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
        <p>The keyboard still uses the keys saved before.</p>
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
          {isOnGitHub && commit && pending.length === 0 && (
            <span>Saved to GitHub.</span>
          )}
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
                Open your .keymap first, or its combos and macros are lost.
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
            Download the files
          </Button>
          {children}
        </li>
        <li>
          {isOnGitHub ? (
            commit && pending.length === 0 ? (
              <BuildState build={build} />
            ) : (
              <span>GitHub builds the firmware.</span>
            )
          ) : (
            <span>
              Put them into <code>config</code> in your zmk-config. GitHub
              builds the firmware.{" "}
              <button type="button" className="link" onClick={onGitHub}>
                Let Studio do it
              </button>
            </span>
          )}
        </li>
        <li>
          <span>Flash it and connect the keyboard again.</span>
          {firmware.state !== "telling" &&
            isSent &&
            (isSure ? (
              <div className="w-care">
                <span>
                  This erases what is saved on the keyboard. A copy stays under
                  Changes.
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
