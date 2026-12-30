// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  MANIFESTS,
  MODULE_FOLDERS,
  readManifest,
  type Files,
} from "../../src/layouts/read/files";
import { isLicenceFile } from "../../src/layouts/read/licence";

const run = promisify(execFile);
const MOST = 64 * 1024 * 1024;
const NAME = /^[\w-]+\/[\w.-]+$/;
/** What a keymap can be made of, and what stands around it. */
const WANTED = /\.(keymap|dtsi|h|overlay|dts)$|(^|\/)west\.yml$/;
const NOT_WANTED = /(^|\/)(zephyr|app|node_modules)\//;
/** One that has more is the source of a firmware. Its files come one by one. */
const MANY_FILES = 1_500;

/** Many files of a repository with one call. Each call takes longer than its files. */
async function readAll(
  place: string,
  names: readonly string[],
): Promise<Map<string, string>> {
  const child = spawn("git", ["-C", place, "cat-file", "--batch"], {
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" },
    stdio: ["pipe", "pipe", "ignore"],
  });
  child.stdin.end(names.map((name) => `HEAD:${name}\n`).join(""));
  const pieces: Buffer[] = [];
  for await (const piece of child.stdout) pieces.push(piece as Buffer);
  const all = Buffer.concat(pieces);
  const texts = new Map<string, string>();
  let at = 0;
  for (const name of names) {
    const end = all.indexOf("\n", at);
    if (end < 0) break;
    const size = / blob (\d+)$/.exec(all.toString("utf8", at, end))?.[1];
    at = end + 1;
    if (size === undefined) continue;
    texts.set(name, all.toString("utf8", at, at + Number(size)));
    at += Number(size) + 1;
  }
  return texts;
}

/**
 * A repository from GitHub, fetched without unpacking it. Nothing in it is ever run, and
 * no file of it is written to the disk by its own name.
 */
export interface Clone extends Files {
  repo: string;
  /** The commit. */
  at: string;
  /** Room for the next one. It can still be read. */
  forget: () => void;
}

export class Disk {
  private readonly clones = new Map<string, Promise<Clone>>();
  constructor(
    private readonly folder: string,
    /** Fetch again what is there already. */
    private readonly isFresh = false,
  ) {}

  /** With a branch, a tag or a commit, or as it is now. */
  open(repo: string, revision = ""): Promise<Clone> {
    const key = `${repo}@${revision}`;
    let clone = this.clones.get(key);
    if (!clone) {
      clone = this.fetch(repo, revision).then((it) => {
        // Pictures of keyboards are asked for by the commit that they were found in.
        this.clones.set(`${repo}@${it.at}`, Promise.resolve(it));
        return it;
      });
      this.clones.set(key, clone);
    }
    return clone;
  }

  private async fetch(repo: string, revision: string): Promise<Clone> {
    if (!NAME.test(repo)) throw new Error(`${repo} is not a repository`);
    if (/^-|\.\.|[\s:]/.test(revision)) {
      throw new Error(`${revision} is not a branch`);
    }
    const place = join(
      this.folder,
      `${repo.replace("/", "_")}__${revision.replace(/[^\w.-]/g, "_")}`,
    );
    const git = async (...args: string[]) =>
      (
        await run("git", ["-C", place, ...args], {
          env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
          maxBuffer: MOST,
          timeout: 180_000,
        })
      ).stdout;
    if (this.isFresh || !existsSync(join(place, "done"))) {
      await rm(place, { recursive: true, force: true });
      await mkdir(place, { recursive: true });
      await git("init", "-q");
      await git("remote", "add", "origin", `https://github.com/${repo}`);
      const how = ["-q", "--depth", "1", "--filter=blob:limit=150k"];
      const fetch = (what: string) => git("fetch", ...how, "origin", what);
      // A branch that is gone by now. Then what is newest has to do.
      if (revision) await fetch(revision).catch(() => fetch("HEAD"));
      else await fetch("HEAD");
      await git("update-ref", "--no-deref", "HEAD", "FETCH_HEAD");
      await writeFile(join(place, "done"), "");
    }
    const names = new Set(
      (await git("ls-tree", "-r", "-z", "--name-only", "HEAD"))
        .split("\0")
        .filter(Boolean),
    );
    const wanted = [...names]
      .filter(
        (path) =>
          isLicenceFile(path) || (WANTED.test(path) && !NOT_WANTED.test(path)),
      )
      .filter((path) => !path.includes("\n"))
      .slice(0, MANY_FILES);
    let texts: Promise<Map<string, string>> | undefined;
    const own = async (path: string) => {
      if (!names.has(path)) return undefined;
      texts ??= readAll(place, wanted);
      // One that was too large to come along ends the list. Then they come alone.
      return (
        (await texts).get(path) ??
        git("show", `HEAD:${path}`).catch(() => undefined)
      );
    };
    return {
      repo,
      at: (await git("rev-parse", "HEAD")).trim(),
      names,
      forget: () => {
        texts = undefined;
      },
      text: async (path) => {
        const far = /^\/\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/.exec(path);
        if (!far) return own(path);
        const [, other, revision, inside] = far;
        return (await this.open(other, decodeURIComponent(revision))).text(
          inside,
        );
      },
      outside: async (name) => {
        const manifest = MANIFESTS.find((path) => names.has(path));
        const modules = readManifest((manifest && (await own(manifest))) ?? "");
        for (const { branch: revision, repo: other } of modules) {
          const module = await this.open(other, revision).catch(
            () => undefined,
          );
          const inside = MODULE_FOLDERS.map((part) => part + name).find(
            (path) => module?.names.has(path),
          );
          if (inside) {
            return `//${other}/${encodeURIComponent(revision)}/${inside}`;
          }
        }
        return undefined;
      },
    };
  }
}
