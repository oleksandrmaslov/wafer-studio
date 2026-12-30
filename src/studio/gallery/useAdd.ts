// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useRef, useState } from "react";
import { keyOf, openLayout, type Layout, type Opened } from "../../layouts";
import { entryOf } from "../../layouts/entry";
import { openRemote, readRemote, reasonOf } from "../../layouts/live";
import { keymapsIn } from "../../layouts/read/keymaps";
import { parsePlace } from "../github/api";

/** Everything is fetched from GitHub one by one, so not all of a hundred. */
const MOST_KEYMAPS = 24;
const AT_ONCE = 3;

/** A keymap of the repository, and what became of it. */
export interface Candidate {
  file: string;
  /** As short as it can be without having the same name as another one. */
  name: string;
  layout?: Layout;
  opened?: Opened;
  /** Why it cannot be in the gallery. */
  why?: string;
}
interface Looked {
  repo: string;
  candidates: Candidate[];
  /** How many there are to read. */
  of: number;
}

function shortNames(files: readonly string[]): string[] {
  const last = (path: string, count: number) =>
    path.split("/").slice(-count).join("/");
  return files.map((file) => {
    let count = 1;
    const isTaken = () =>
      files.some(
        (other) => other !== file && last(other, count) === last(file, count),
      );
    while (isTaken() && last(file, count) !== file) count += 1;
    return last(file, count);
  });
}

/**
 * Pictures of keyboards that others in the gallery have. Somebody who bought theirs has
 * the keymap, and rarely the drawing.
 */
const picturesIn = (all: readonly Layout[]) =>
  all.flatMap(({ at, board, parts, repo }) =>
    board
      ? []
      : parts
          .filter((path) => /\.(dtsi|overlay|dts)$/.test(path))
          .map((path) =>
            path.startsWith("//") ? path : `//${repo}/${at}/${path}`,
          ),
  );

const UPSTREAM = "https://github.com/oleksandrmaslov/wafer-studio";

/**
 * GitHub's page for a new file, with everything filled in. Whoever may not write to this
 * repository gets a copy of it there, and a pull request at the end.
 */
export function requestFor(layout: Layout): string {
  const { repo } = layout;
  const url = new URL(`${UPSTREAM}/new/main`);
  const name = `${repo.replace("/", "_")}_${layout.file.split("/").pop()}`;
  url.searchParams.set(
    "filename",
    `src/layouts/added/${name.replace(/[^\w.-]/g, "-").replace(/\.keymap$/, "")}.json`,
  );
  url.searchParams.set("value", `${JSON.stringify(layout, null, 2)}\n`);
  url.searchParams.set("message", `feat: add the layout of ${repo}`);
  return url.href;
}

export function useAdd(all: readonly Layout[]) {
  const [looked, setLooked] = useState<Looked>();
  const [isBusy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string>();
  const [chosen, setChosen] = useState<string>();
  const [title, setTitle] = useState("");
  /** Only the last question counts. */
  const round = useRef(0);

  const look = async (text: string) => {
    round.current += 1;
    const mine = round.current;
    const isLast = () => round.current === mine;
    setLooked(undefined);
    setChosen(undefined);
    setTrouble(undefined);
    setTitle("");
    const place = parsePlace(text);
    if (!place) {
      setTrouble(
        "That is no repository on GitHub. It looks like name/zmk-config.",
      );
      return;
    }
    setBusy(true);
    try {
      const remote = await openRemote(`${place.owner}/${place.name}`);
      const wanted = /\/blob\/[^/]+\/([^?#]+\.keymap)/.exec(text)?.[1];
      const files = keymapsIn(remote.names)
        .sort(
          (left, right) =>
            Number(right === wanted) - Number(left === wanted) ||
            left.length - right.length,
        )
        .slice(0, MOST_KEYMAPS);
      if (files.length === 0) {
        if (isLast()) setTrouble("There is no .keymap file in it.");
        return;
      }
      const names = shortNames(files);
      const pictures = picturesIn(all);
      const candidates: Candidate[] = [];
      const show = () => {
        if (!isLast()) return;
        const { repo } = remote;
        // The ones that go come first.
        const done = candidates.filter(Boolean);
        setLooked({
          repo,
          of: files.length,
          candidates: [
            ...done.filter(({ layout }) => layout),
            ...done.filter(({ layout }) => !layout),
          ],
        });
      };
      show();
      let next = 0;
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          while (next < files.length && isLast()) {
            const at = next;
            next += 1;
            const [file, name] = [files[at], names[at]];
            try {
              const found = await readRemote(remote, file, pictures);
              const layout = entryOf({ ...remote, file }, found);
              const opened = openLayout(layout, found);
              candidates[at] = { file, name, layout, opened };
              if (isLast()) setChosen((before) => before ?? file);
            } catch (error) {
              candidates[at] = { file, name, why: reasonOf(error) };
            }
            show();
          }
        }),
      );
    } catch (error) {
      if (isLast()) setTrouble(reasonOf(error));
    } finally {
      if (isLast()) setBusy(false);
    }
  };

  const picked = looked?.candidates.find(({ file }) => file === chosen);
  const name = title.trim();
  const layout: Layout | undefined = picked?.layout && {
    ...picked.layout,
    ...(name ? { title: name } : {}),
  };
  return {
    chosen,
    isBusy,
    layout,
    look,
    looked,
    opened: picked?.opened,
    /** It is in the gallery already. */
    there: layout && all.find((other) => keyOf(other) === keyOf(layout)),
    title,
    trouble,
    setChosen,
    setTitle,
  };
}
