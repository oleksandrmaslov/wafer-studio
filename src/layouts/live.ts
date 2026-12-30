// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { isPreview } from "../studio/where";
import type { Content, Layout } from "./entry";
import {
  MANIFESTS,
  MODULE_FOLDERS,
  readManifest,
  type Files,
} from "./read/files";
import { NotALayout, readLayout } from "./read/layout";
import { boardName, picturePaths } from "./read/picture";

/*
 * Keymaps from GitHub, read by the page itself. This is how the layouts are shown whose
 * authors did not say that others may copy them, and how the form looks at a new one.
 */

const RAW = "https://raw.githubusercontent.com";
const API: string = import.meta.env.VITE_GITHUB_API ?? "https://api.github.com";

/** A sentence for the person. */
export class NotReached extends Error {}
const offline = () =>
  new NotReached(
    isPreview
      ? "This preview can't reach GitHub. The real page can."
      : "GitHub can't be reached from here.",
  );

const safe = (path: string) =>
  path.split("/").map(encodeURIComponent).join("/");

/** A file of a repository, or `//owner/repo/branch/path` of another one. */
function addressOf(repo: string, revision: string, path: string): string {
  const far = /^\/\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/.exec(path);
  return far
    ? `${RAW}/${far[1]}/${safe(decodeURIComponent(far[2]))}/${safe(far[3])}`
    : `${RAW}/${repo}/${safe(revision)}/${safe(path)}`;
}

async function get(address: string): Promise<string | undefined> {
  const response = await fetch(address).catch(() => {
    throw offline();
  });
  if (response.status === 404) return undefined;
  if (response.status === 403 || response.status === 429) {
    throw new NotReached(
      "GitHub lets nobody read this often. Try again in a few minutes.",
    );
  }
  if (!response.ok) throw new NotReached("GitHub does not answer right now.");
  return response.text();
}

/** Each file only once, also when it does not exist. */
function reader(repo: string, revision: string) {
  const texts = new Map<string, Promise<string | undefined>>();
  return (path: string) => {
    let text = texts.get(path);
    if (!text) {
      text = get(addressOf(repo, revision, path));
      texts.set(path, text);
    }
    return text;
  };
}

async function readAt(layout: Layout, revision: string): Promise<Content> {
  const { defines, file, parts, repo } = layout;
  const text = reader(repo, revision);
  // All at once. Otherwise each file would only show the next one.
  await Promise.all([file, ...parts].map(text));
  const files: Files = {
    names: new Set([file, ...parts].filter((path) => !path.startsWith("//"))),
    text,
    outside: async (name) =>
      parts.find((path) => path.startsWith("//") && path.endsWith(`/${name}`)),
  };
  return readLayout(files, file, {
    defines,
    pictures: {
      named: parts.filter((path) => /\.(dtsi|overlay|dts)$/.test(path)),
      other: [],
    },
  });
}

/**
 * As it was when the crawler was there, so it fits what the list says about it. When
 * somebody has rewritten the history since, as it is today.
 */
export async function readLive(layout: Layout): Promise<Content> {
  try {
    return await readAt(layout, layout.at);
  } catch (error) {
    if (error instanceof NotReached) throw error;
    return readAt(layout, "HEAD");
  }
}

// ---- Any repository, for the form ------------------------------------------------------

export interface Remote extends Files {
  repo: string;
  stars: number;
  at: string;
}

interface Tree {
  tree: { path: string; type: string; size?: number }[];
}

async function ask(path: string, accept: string): Promise<Response> {
  const response = await fetch(`${API}/repos/${path}`, {
    headers: { Accept: accept },
  }).catch(() => {
    throw offline();
  });
  if (response.status === 404 || response.status === 409) {
    throw new NotReached(
      "GitHub has no public repository with this name, or it is empty.",
    );
  }
  if (response.status === 403 || response.status === 429) {
    throw new NotReached(
      "GitHub lets nobody read this often. Try again in an hour.",
    );
  }
  if (!response.ok) throw new NotReached("GitHub does not answer right now.");
  return response;
}

/** Three questions to the API of sixty in an hour. The files themselves cost none. */
export async function openRemote(place: string): Promise<Remote> {
  const JSON_TYPE = "application/vnd.github+json";
  const about = await ask(place, JSON_TYPE);
  const { full_name: repo, stargazers_count: stars } = (await about.json()) as {
    full_name: string;
    stargazers_count: number;
  };
  const commit = await ask(
    `${repo}/commits/HEAD`,
    "application/vnd.github.sha",
  );
  const at = (await commit.text()).trim();
  const list = await ask(`${repo}/git/trees/${at}?recursive=1`, JSON_TYPE);
  const { tree } = (await list.json()) as Tree;
  const names = new Set(
    tree
      .filter(({ size = 0, type }) => type === "blob" && size < 150_000)
      .map(({ path }) => path),
  );
  const text = reader(repo, at);
  return {
    repo,
    stars,
    at,
    names,
    text,
    outside: async (name) => {
      const manifest = MANIFESTS.find((path) => names.has(path));
      const modules = readManifest((manifest && (await text(manifest))) ?? "");
      const places = modules.flatMap(({ branch, repo: other }) =>
        MODULE_FOLDERS.map(
          (folder) =>
            `//${other}/${encodeURIComponent(branch)}/${folder}${name}`,
        ),
      );
      const found = await Promise.all(places.map(text));
      return places.find((_, at) => found[at] !== undefined);
    },
  };
}

/** Every file that may have a picture is one more to fetch, and most have none. */
const MOST_PICTURES = 8;
export function readRemote(
  remote: Remote,
  file: string,
  /** Of keyboards that others have. */
  pictures: readonly string[] = [],
) {
  const { named, other } = picturePaths(remote.names, file);
  const same = pictures.filter((path) => boardName(path) === boardName(file));
  return readLayout(remote, file, {
    pictures: {
      named: [...named, ...same].slice(0, MOST_PICTURES),
      other: other
        .filter((path) => /layout/.test(path))
        .slice(0, MOST_PICTURES),
    },
  });
}

/** What went wrong, for the person who waits. */
export const reasonOf = (error: unknown): string =>
  error instanceof NotReached || error instanceof NotALayout
    ? error.message
    : "Studio can't read this keymap.";
