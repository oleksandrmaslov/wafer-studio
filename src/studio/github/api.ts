// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * The zmk-config of a person, on GitHub. This page talks to GitHub itself, there
 * is no server of ours in between. Reading a public one needs no account.
 */
import { isPreview } from "../where";

const API: string = import.meta.env.VITE_GITHUB_API ?? "https://api.github.com";

export interface Place {
  owner: string;
  name: string;
  branch?: string;
}

export interface Repo extends Required<Place> {
  isPrivate: boolean;
  /** The person who has signed in may write here. */
  canWrite: boolean;
}

export interface RepoFile {
  path: string;
  /** Git's name for exactly this text. */
  sha: string;
  text: string;
}

export interface Build {
  state: "waiting" | "running" | "done" | "failed";
  /** The page of the build on GitHub. */
  address: string;
  /** The firmware. GitHub hands it out to who is signed in there. */
  firmware: { name: string; address: string }[];
  /** The step that went wrong. */
  failed?: string;
}

export type Trouble = "sign-in" | "gone" | "conflict" | "limit" | "offline";

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly trouble?: Trouble,
  ) {
    super(message);
  }
}

/** A link to it, or `name/zmk-config`. */
export function parsePlace(text: string): Place | undefined {
  const found =
    /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^\s?#]+))?\/?(?:[?#].*)?$/.exec(
      text.trim(),
    );
  if (!found) return undefined;
  const [, owner, name, rest] = found;
  if (name === "." || name === "..") return undefined;
  // A branch may have a slash in it, but behind it there may be a folder as well.
  const branch = rest && decodeURIComponent(rest.split("/")[0]);
  return { owner, name, branch };
}

const encode = (path: string) =>
  path.split("/").map(encodeURIComponent).join("/");

async function ask<T>(
  token: string | undefined,
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      method: init.method,
      signal: init.signal,
      // What was read a minute ago may be old now.
      cache: "no-store",
      headers: {
        Accept: "application/vnd.github+json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch (cause) {
    if (init.signal?.aborted) throw cause;
    throw new GitHubError(
      isPreview
        ? "This preview can't reach GitHub. Open your .keymap as a file instead."
        : "GitHub can't be reached right now.",
      "offline",
    );
  }
  if (response.ok) return (await response.json()) as T;
  const { status } = response;
  if (status === 401) {
    throw new GitHubError(
      "GitHub does not accept this sign-in any more. Sign in again.",
      "sign-in",
    );
  }
  if (response.headers.get("x-ratelimit-remaining") === "0") {
    throw new GitHubError(
      token
        ? "GitHub wants a break. Try again in a while."
        : "GitHub answers only a few questions without an account. Sign in, or try again in an hour.",
      "limit",
    );
  }
  if (status === 403) {
    throw new GitHubError(
      "GitHub does not allow this with your sign-in. It needs to write to “Contents” of this repository.",
      "sign-in",
    );
  }
  if (status === 404) {
    throw new GitHubError(
      token
        ? "GitHub does not find it. Is the link right, and may your sign-in see this repository?"
        : "GitHub does not find it. If the link is right it is private, so sign in first.",
      "gone",
    );
  }
  if (status === 409 || status === 422) {
    throw new GitHubError(
      "Something changed on GitHub in the meantime. Open it again.",
      "conflict",
    );
  }
  throw new GitHubError(`GitHub answered with an error (${status}).`);
}

const at = ({ name, owner }: Place) => `/repos/${owner}/${name}`;

export async function openRepo(token: string | undefined, place: Place) {
  const about = await ask<{
    name: string;
    owner: { login: string };
    default_branch: string;
    private: boolean;
    permissions?: { push?: boolean };
  }>(token, at(place));
  const repo: Repo = {
    owner: about.owner.login,
    name: about.name,
    branch: place.branch ?? about.default_branch,
    isPrivate: about.private,
    canWrite: Boolean(token && about.permissions?.push),
  };
  return repo;
}

interface TreeEntry {
  path: string;
  type: string;
  sha: string;
}

export interface Snapshot {
  commit: string;
  files: Pick<RepoFile, "path" | "sha">[];
}

/** Every file, at one moment. */
export async function listFiles(
  token: string | undefined,
  repo: Repo,
): Promise<Snapshot> {
  const head = await ask<{ object: { sha: string } }>(
    token,
    `${at(repo)}/git/ref/heads/${encode(repo.branch)}`,
  );
  const commit = head.object.sha;
  const { tree } = await ask<{ tree: TreeEntry[] }>(
    token,
    `${at(repo)}/git/trees/${commit}?recursive=1`,
  );
  return {
    commit,
    files: tree
      .filter(({ type }) => type === "blob")
      .map(({ path, sha }) => ({ path, sha })),
  };
}

/** The keymaps in it, those in `config` first. A copy of ZMK is not one of them. */
export const keymapsIn = ({ files }: Snapshot) =>
  files
    .filter(
      ({ path }) =>
        path.endsWith(".keymap") && !/(^|\/)(zmk|modules|app)\//.test(path),
    )
    .sort(
      (left, right) =>
        Number(right.path.startsWith("config/")) -
          Number(left.path.startsWith("config/")) ||
        left.path.localeCompare(right.path),
    );

export async function readFile(
  token: string | undefined,
  repo: Repo,
  { path, sha }: Pick<RepoFile, "path" | "sha">,
): Promise<RepoFile> {
  const { content } = await ask<{ content: string }>(
    token,
    `${at(repo)}/git/blobs/${sha}`,
  );
  const bytes = Uint8Array.from(atob(content.replace(/\s/g, "")), (letter) =>
    letter.charCodeAt(0),
  );
  return { path, sha, text: new TextDecoder().decode(bytes) };
}

/**
 * All files as one commit, on top of what is there now. Not when one of them has
 * changed since it was read: then somebody else's work would be gone.
 */
export async function commitFiles(
  token: string,
  repo: Repo,
  files: { path: string; text: string; before?: string }[],
  message: string,
): Promise<{ commit: string; address: string }> {
  const now = await listFiles(token, repo);
  for (const { before, path } of files) {
    if (now.files.find((file) => file.path === path)?.sha !== before) {
      throw new GitHubError(
        `${path.split("/").pop()} was changed on GitHub since Studio read it. Read it again, so that nothing gets lost.`,
        "conflict",
      );
    }
  }
  const { sha: tree } = await ask<{ sha: string }>(
    token,
    `${at(repo)}/git/trees`,
    {
      method: "POST",
      body: {
        base_tree: now.commit,
        tree: files.map(({ path, text }) => ({
          path,
          mode: "100644",
          type: "blob",
          content: text,
        })),
      },
    },
  );
  const { html_url: address, sha: commit } = await ask<{
    sha: string;
    html_url: string;
  }>(token, `${at(repo)}/git/commits`, {
    method: "POST",
    body: { message, tree, parents: [now.commit] },
  });
  // Never by force. If somebody was faster GitHub says no, and nothing happens.
  await ask(token, `${at(repo)}/git/refs/heads/${encode(repo.branch)}`, {
    method: "PATCH",
    body: { sha: commit, force: false },
  });
  return { commit, address };
}

interface Run {
  id: number;
  html_url: string;
  status: string;
  conclusion: string | null;
}

/** How far GitHub is with building a commit. Undefined: nothing builds it (yet). */
export async function readBuild(
  token: string | undefined,
  repo: Repo,
  commit: string,
): Promise<Build | undefined> {
  const { workflow_runs: runs } = await ask<{ workflow_runs: Run[] }>(
    token,
    `${at(repo)}/actions/runs?head_sha=${commit}`,
  );
  // The one that makes firmware. Others may draw a picture of the keymap.
  const sorted = [...runs].sort((left, right) => left.id - right.id);
  for (const run of sorted) {
    const address = run.html_url;
    if (run.status !== "completed") {
      return {
        state: run.status === "in_progress" ? "running" : "waiting",
        address,
        firmware: [],
      };
    }
    if (run.conclusion !== "success") {
      const { jobs } = await ask<{
        jobs: {
          name: string;
          conclusion: string | null;
          html_url: string;
          steps?: { name: string; conclusion: string | null }[];
        }[];
      }>(token, `${at(repo)}/actions/runs/${run.id}/jobs`);
      const job = jobs.find(({ conclusion }) => conclusion === "failure");
      const step = job?.steps?.find(
        ({ conclusion }) => conclusion === "failure",
      );
      return {
        state: "failed",
        address: job?.html_url ?? address,
        firmware: [],
        failed: [job?.name, step?.name].filter(Boolean).join(": "),
      };
    }
    const { artifacts } = await ask<{
      artifacts: { id: number; name: string; expired: boolean }[];
    }>(token, `${at(repo)}/actions/runs/${run.id}/artifacts`);
    const firmware = artifacts
      .filter(({ expired }) => !expired)
      .map(({ id, name }) => ({ name, address: `${address}/artifacts/${id}` }));
    if (firmware.length > 0) return { state: "done", address, firmware };
  }
  return undefined;
}
