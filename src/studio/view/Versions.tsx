// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useMemo } from "react";
import { X } from "lucide-react";
import { changesTo } from "../model/versions";
import { layerName } from "../model/view";
import type { StudioModel } from "../useStudio";
import { Button } from "./kit";

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});
const day = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "long",
});

function when(at: number): string {
  const date = new Date(at);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const isOn = (other: Date) => date.toDateString() === other.toDateString();
  const name = isOn(new Date())
    ? "Today"
    : isOn(yesterday)
      ? "Yesterday"
      : day.format(date);
  return `${name}, ${clock.format(date)}`;
}

const KINDS = {
  found: "As it was when Studio first saw it",
  saved: "Saved",
  kept: "Kept by you",
  file: "From a file",
} as const;

/**
 * There is always a way back. Point at a version and the board shows what it
 * would change, choose it and it is on the board, to be saved like any change.
 */
export function Versions({ studio }: { studio: StudioModel }) {
  const { editor, keymap, layers, leaveTools, setPreview, setVersionId } =
    studio;
  const { catalog, forgetVersion, keepVersion, versions, write } = editor;
  const rows = useMemo(
    () =>
      versions.map((version) => {
        const { changes, missing } = keymap
          ? changesTo(version, keymap, catalog)
          : { changes: new Map(), missing: [] };
        const count = [...changes.values()].reduce(
          (sum, keys) => sum + keys.size,
          0,
        );
        return { version, changes, missing, count };
      }),
    [catalog, keymap, versions],
  );
  return (
    <section data-list="" className="versions">
      <h3>Go back to</h3>
      {rows.length === 0 && (
        <p className="none">Studio keeps a version each time you save.</p>
      )}
      <ol>
        {rows.map(({ version, changes, missing, count }) => {
          const show = () => {
            if (count === 0) return;
            setVersionId(version.id);
            setPreview({ label: when(version.at), changes });
          };
          const where = [...changes.keys()].map((id) => layerName(layers, id));
          return (
            <li key={version.id}>
              <button
                type="button"
                className="version"
                disabled={count === 0}
                title={
                  missing.length > 0
                    ? `Not possible any more: ${missing.join(", ")}`
                    : count > 0
                      ? `Changes ${where.join(", ")}`
                      : undefined
                }
                onPointerEnter={show}
                onFocus={show}
                onPointerLeave={leaveTools}
                onBlur={leaveTools}
                onClick={() => {
                  leaveTools();
                  write(`going back to ${when(version.at)}`, changes);
                }}
              >
                <b>{version.label || when(version.at)}</b>
                <span>
                  {version.label ? when(version.at) : KINDS[version.kind]}
                </span>
                <span data-end="">
                  {count === 0
                    ? "Same as now"
                    : `${count} ${count === 1 ? "key" : "keys"}`}
                </span>
              </button>
              <Button
                square
                aria-label={`Forget the version of ${when(version.at)}`}
                title="Forget it"
                onClick={() => forgetVersion(version.id)}
              >
                <X size={16} aria-hidden="true" />
              </Button>
            </li>
          );
        })}
      </ol>
      <Button
        kind="tinted"
        size="m"
        className="all"
        title="Versions stay in this browser. A file keeps them anywhere else."
        onClick={() => keepVersion()}
      >
        Keep how it is now
      </Button>
    </section>
  );
}

/** What people notice only when they are already typing somewhere else. */
export function Advice({ studio }: { studio: StudioModel }) {
  const { findings, fix } = studio;
  if (findings.length === 0) return null;
  return (
    <section data-list="" className="advice">
      <h3>Worth a look</h3>
      <ol>
        {findings.map((finding) => (
          <li key={finding.id}>
            <i className="look" aria-hidden="true" />
            <div>
              <b>{finding.title}</b>
              <p>{finding.detail}</p>
              {finding.fix && (
                <Button kind="tinted" onClick={() => fix(finding)}>
                  {finding.fix.kind === "show" ? "Show me" : "Choose a key"}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
