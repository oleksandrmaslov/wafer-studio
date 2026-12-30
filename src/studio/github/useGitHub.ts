// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Around } from "../code/beside";
import { diffLines } from "../code/diff";
import type { OwnCode } from "../code/own";
import {
  commitFiles,
  GitHubError,
  keymapsIn,
  listFiles,
  openRepo,
  parsePlace,
  readBuild,
  readFile,
  type Build,
  type Place,
  type Repo,
  type RepoFile,
} from "./api";
import {
  continueWithGitHub,
  findMessenger,
  readSession,
  renewed,
  storeSession,
  type Session,
} from "./signIn";

/** What stays between two visits. The files themselves are read again. */
interface Known extends Required<Place> {
  path: string;
  /** The last one that Studio has written, until its firmware is there. */
  commit?: string;
}

export interface Linked {
  repo: Repo;
  /** Every keymap in it. */
  paths: string[];
  keymap: RepoFile;
  conf?: RepoFile;
  /** Why Studio can only read it. */
  blocked?: string;
}

export interface Pending {
  path: string;
  text: string;
  /** Git's name of what is there now. Undefined: a new file. */
  before?: string;
  added: number;
  removed: number;
}

const POLL_MS = 10_000;
/** Keymaps that are looked at to find the right one. */
const MOST_TRIES = 8;
/** After that nobody builds this. */
const PATIENCE_MS = 90_000;
const slot = (serial: string) => `wafer.repo.${serial}`;
const nameOf = (path: string) => path.split("/").at(-1) ?? path;
const confOf = (path: string) => path.replace(/\.keymap$/, ".conf");
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

function readKnown(serial: string): Known | undefined {
  try {
    const raw = localStorage.getItem(slot(serial));
    return raw ? (JSON.parse(raw) as Known) : undefined;
  } catch {
    return undefined;
  }
}

function storeKnown(serial: string, known: Known | undefined) {
  try {
    if (known) localStorage.setItem(slot(serial), JSON.stringify(known));
    else localStorage.removeItem(slot(serial));
  } catch {
    // Then the link is typed again next time.
  }
}

/**
 * The config of this keyboard on GitHub: read it, write it as one commit, and
 * wait for the firmware. Nothing is written before somebody presses the button.
 */
export function useGitHub({
  compose,
  fit,
  name,
  onSaved,
  own,
  patch,
  serial,
}: {
  /** The files with what is on the board now. Undefined: no keyboard yet. */
  compose: (
    source: string,
    conf: string,
  ) => { keymap: string; conf: string; isRewritten: boolean } | undefined;
  /** What stands around the keys in a file. Throws when Studio can't write it. */
  fit: (source: string, conf: string) => Around;
  name: string | undefined;
  onSaved: () => void;
  own: OwnCode;
  patch: (part: Partial<OwnCode>) => void;
  serial: string | undefined;
}) {
  const [session, setSessionState] = useState<Session | undefined>(readSession);
  const [known, setKnownState] = useState<Known>();
  /** Asked for, but not to be seen without signing in. */
  const [wanted, setWanted] = useState<Place>();
  const [linked, setLinked] = useState<Linked>();
  const [build, setBuild] = useState<Build | "none">();
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<GitHubError>();
  const [code, setCode] = useState<{ code: string; address: string }>();
  const [canContinue, setCanContinue] = useState(false);
  const stop = useRef<AbortController>();

  const setSession = useCallback((next: Session | undefined) => {
    storeSession(next);
    setSessionState(next);
  }, []);
  const setKnown = useCallback(
    (next: Known | undefined) => {
      if (serial) storeKnown(serial, next);
      setKnownState(next);
    },
    [serial],
  );

  useEffect(() => {
    setLinked(undefined);
    setBuild(undefined);
    setProblem(undefined);
    setKnownState(serial ? readKnown(serial) : undefined);
  }, [serial]);

  /** One thing at a time, with what went wrong in words. */
  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
      return true;
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) {
        setProblem(
          cause instanceof GitHubError
            ? cause
            : new GitHubError(
                cause instanceof Error ? cause.message : "That did not work.",
              ),
        );
      }
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const tokenNow = useCallback(async () => {
    if (!session) return undefined;
    const next = await renewed(session);
    if (next !== session) setSession(next);
    return next.token;
  }, [session, setSession]);

  const load = useCallback(
    async (place: Place, path?: string, token?: string) => {
      const repo = await openRepo(token, place);
      const snapshot = await listFiles(token, repo);
      const keymaps = keymapsIn(snapshot);
      if (keymaps.length === 0) {
        throw new GitHubError(
          "There is no .keymap in this repository. It should be the one that builds your firmware.",
        );
      }
      const read = async (file: (typeof keymaps)[number]) => {
        const confEntry = snapshot.files.find(
          (entry) => entry.path === confOf(file.path),
        );
        const [keymap, conf] = await Promise.all([
          readFile(token, repo, file),
          confEntry && readFile(token, repo, confEntry),
        ]);
        try {
          return { around: fit(keymap.text, conf?.text ?? ""), conf, keymap };
        } catch (cause) {
          const blocked =
            cause instanceof Error ? cause.message : "This file can't be read.";
          return { blocked, conf, keymap };
        }
      };
      const chosen = keymaps.find((entry) => entry.path === path);
      const isNamed = ({ path: file }: { path: string }) =>
        plain(nameOf(file).replace(/\.keymap$/, "")) === plain(name ?? "");
      // The one with the name of the keyboard, or the first that has its keys.
      const likely = chosen
        ? [chosen]
        : [...keymaps]
            .sort(
              (left, right) => Number(isNamed(right)) - Number(isNamed(left)),
            )
            .slice(0, MOST_TRIES);
      let found: Awaited<ReturnType<typeof read>> | undefined;
      for (const file of likely) {
        const next = await read(file);
        found ??= next;
        if (next.around) {
          found = next;
          break;
        }
      }
      if (!found) return undefined;
      const { around, blocked, conf, keymap } = found;
      const file = keymap;
      setLinked({
        blocked,
        conf,
        keymap,
        paths: keymaps.map((entry) => entry.path),
        repo,
      });
      setKnown({
        branch: repo.branch,
        commit: known?.path === file.path ? known.commit : undefined,
        name: repo.name,
        owner: repo.owner,
        path: file.path,
      });
      return around;
    },
    [fit, known, name, setKnown],
  );

  /** What was written on here and is not in that file. */
  const [other, setOther] = useState<Around>();
  const take = useCallback(
    (around: Around, path: string) => {
      setOther(undefined);
      patch({
        ...around,
        names: { conf: nameOf(confOf(path)), keymap: nameOf(path) },
      });
    },
    [patch],
  );
  const offer = useCallback(
    (around: Around | undefined, path: string) => {
      if (!around) return;
      const isUntouched = !own.head && !own.conf;
      const isSame = own.head === around.head && own.conf === around.conf;
      if (isUntouched || isSame) return take(around, path);
      patch({ names: { conf: nameOf(confOf(path)), keymap: nameOf(path) } });
      setOther(around);
    },
    [own.conf, own.head, patch, take],
  );

  const connect = useCallback(
    (text: string, path?: string) =>
      run(async () => {
        const place = parsePlace(text);
        if (!place) {
          throw new GitHubError(
            "That is no link to a repository. It looks like github.com/you/zmk-config.",
          );
        }
        setWanted(place);
        const around = await load(place, path, await tokenNow());
        const file = path ?? readKnownPath(serial);
        offer(around, file ?? "");
      }),
    [load, offer, run, serial, tokenNow],
  );

  const again = useCallback(
    (token?: string) =>
      run(async () => {
        if (!known) return;
        const around = await load(
          known,
          known.path,
          token ?? (await tokenNow()),
        );
        offer(around, known.path);
      }),
    [known, load, offer, run, tokenNow],
  );

  const signInWithKey = useCallback(
    (token: string, isKept: boolean) =>
      run(async () => {
        const next: Session = { isKept, token: token.trim() };
        const place = known ?? wanted;
        if (place) {
          const repo = await openRepo(next.token, place);
          if (!repo.canWrite) {
            throw new GitHubError(
              "This key may only read. It needs “Contents: Read and write” for this repository.",
              "sign-in",
            );
          }
          const around = await load(place, known?.path, next.token);
          offer(around, readKnownPath(serial) ?? "");
        }
        setSession(next);
      }),
    [known, load, offer, run, serial, setSession, wanted],
  );

  const signIn = useCallback(
    (isKept: boolean) =>
      run(async () => {
        const ask = await findMessenger();
        if (!ask) {
          throw new GitHubError(
            "Studio has nobody who can ask GitHub. Open it in the desktop app, or start the add-on.",
          );
        }
        stop.current = new AbortController();
        try {
          const next = await continueWithGitHub(ask, {
            isKept,
            onCode: (text, address) => setCode({ address, code: text }),
            signal: stop.current.signal,
          });
          const place = known ?? wanted;
          setSession(next);
          if (place) {
            const around = await load(place, known?.path, next.token);
            offer(around, readKnownPath(serial) ?? "");
          }
        } finally {
          setCode(undefined);
        }
      }),
    [known, load, offer, run, serial, setSession, wanted],
  );

  const signOut = useCallback(() => {
    stop.current?.abort();
    setSession(undefined);
    setLinked(
      (before) =>
        before && { ...before, repo: { ...before.repo, canWrite: false } },
    );
  }, [setSession]);

  const disconnect = useCallback(() => {
    setKnown(undefined);
    setWanted(undefined);
    setLinked(undefined);
    setOther(undefined);
    setBuild(undefined);
    setProblem(undefined);
    patch({ names: undefined });
  }, [patch, setKnown]);

  /** What a save would change there. Empty: GitHub has it already. */
  const next = useMemo(() => {
    if (!linked || linked.blocked) return undefined;
    try {
      return compose(linked.keymap.text, linked.conf?.text ?? "");
    } catch {
      return undefined;
    }
  }, [compose, linked]);
  const pending = useMemo<Pending[]>(() => {
    if (!linked || !next) return [];
    const { conf, keymap } = linked;
    const files = [
      { before: keymap, path: keymap.path, text: next.keymap },
      { before: conf, path: confOf(keymap.path), text: next.conf },
    ];
    return files.flatMap(({ before, path, text }) => {
      if (!before && !text.trim()) return [];
      const rows = diffLines(before?.text.trimEnd() ?? "", text.trimEnd());
      const added = rows.filter(({ kind }) => kind === "add").length;
      const removed = rows.filter(({ kind }) => kind === "del").length;
      return added + removed === 0
        ? []
        : [{ added, before: before?.sha, path, removed, text }];
    });
  }, [linked, next]);

  const save = useCallback(
    (message: string) =>
      run(async () => {
        const token = await tokenNow();
        if (!token || !linked || !known) return;
        const { commit } = await commitFiles(
          token,
          linked.repo,
          pending,
          message.trim() || "Keymap from Wafer Studio",
        );
        setBuild(undefined);
        setKnown({ ...known, commit });
        onSaved();
        // What is there now is what the next change is compared with.
        const snapshot = await listFiles(token, linked.repo);
        const shaOf = (path: string) =>
          snapshot.files.find((file) => file.path === path)?.sha ?? "";
        const textOf = (path: string) =>
          pending.find((file) => file.path === path)?.text;
        const { keymap } = linked;
        const confPath = confOf(keymap.path);
        const confText = textOf(confPath) ?? linked.conf?.text;
        setLinked({
          ...linked,
          conf:
            confText === undefined
              ? undefined
              : { path: confPath, sha: shaOf(confPath), text: confText },
          keymap: {
            path: keymap.path,
            sha: shaOf(keymap.path),
            text: textOf(keymap.path) ?? keymap.text,
          },
        });
      }),
    [known, linked, onSaved, pending, run, setKnown, tokenNow],
  );

  // How far the firmware is. Asked only while somebody waits for it.
  const commit = known?.commit;
  const repo = linked?.repo;
  const token = session?.token;
  useEffect(() => {
    if (!commit || !repo) return;
    let isOver = false;
    let timer: ReturnType<typeof setTimeout>;
    const since = Date.now();
    const look = async () => {
      let next: Build | undefined;
      try {
        next = await readBuild(token, repo, commit);
      } catch {
        // The next time may work. The link to the commit is there anyway.
      }
      if (isOver) return;
      if (next) setBuild(next);
      else if (Date.now() - since > PATIENCE_MS) return setBuild("none");
      if (next?.state === "done" || next?.state === "failed") return;
      timer = setTimeout(() => void look(), POLL_MS);
    };
    void look();
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [commit, repo, token]);

  // Known from last time: read again once the keyboard is there.
  const isFirst = useRef<string>();
  useEffect(() => {
    if (!serial || !known || linked || isBusy) return;
    if (isFirst.current === serial) return;
    isFirst.current = serial;
    void again();
  }, [again, isBusy, known, linked, serial]);

  useEffect(() => {
    let isOver = false;
    void findMessenger().then((ask) => {
      if (!isOver) setCanContinue(Boolean(ask));
    });
    return () => {
      isOver = true;
    };
  }, []);

  return {
    again,
    build,
    canContinue,
    code,
    commit,
    connect,
    disconnect,
    isBusy,
    /** Drawings and notes between the layers would go. */
    isRewritten: Boolean(next?.isRewritten),
    isSignedIn: Boolean(session),
    known,
    linked,
    other,
    pending,
    problem,
    save,
    signIn,
    signInWithKey,
    signOut,
    stop: () => stop.current?.abort(),
    wanted,
    take: () => other && known && take(other, known.path),
    keepOwn: () => setOther(undefined),
  };
}

export type GitHubModel = ReturnType<typeof useGitHub>;

const readKnownPath = (serial: string | undefined) =>
  serial ? readKnown(serial)?.path : undefined;
