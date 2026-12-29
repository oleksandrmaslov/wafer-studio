// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  ArrowLeft,
  ChevronRight,
  Download,
  ExternalLink,
  GitBranch,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import type { StudioModel } from "../useStudio";
import { Button } from "../view/kit";
import type { Build } from "./api";
import { installPage, keyPage } from "./signIn";
import type { GitHubModel, Pending } from "./useGitHub";
import "./github.css";

const nameOf = (path: string) => path.split("/").at(-1) ?? path;

/** Where the person writes, or where to begin with it. */
export function GitHubCard({
  github,
  onOpen,
}: {
  github: GitHubModel;
  onOpen: () => void;
}) {
  const { isBusy, known, linked, pending, problem } = github;
  const canSave = Boolean(linked?.repo.canWrite && !linked.blocked);
  const lines = pending.reduce((sum, { added }) => sum + added, 0);
  return (
    <button type="button" className="gh-card" onClick={onOpen}>
      <GitBranch size={20} aria-hidden="true" />
      <span>
        <b>
          {known ? `${known.owner}/${known.name}` : "Your config on GitHub"}
        </b>
        {known && (
          <small>
            {problem
              ? problem.message
              : isBusy || !linked
                ? "Reading…"
                : !canSave
                  ? `${nameOf(known.path)}, read only`
                  : pending.length === 0
                    ? `${nameOf(known.path)}, up to date`
                    : `${nameOf(known.path)}, ${lines} ${lines === 1 ? "line differs" : "lines differ"}`}
          </small>
        )}
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

const Files = ({ pending }: { pending: readonly Pending[] }) => (
  <ul className="gh-files">
    {pending.map(({ added, before, path, removed }) => (
      <li key={path}>
        <span>
          {path}
          {!before && " (new)"}
        </span>
        <small>
          +{added} −{removed}
        </small>
      </li>
    ))}
  </ul>
);

/** One commit, with what is in it in sight before anybody presses. */
export function SaveToGitHub({ github }: { github: GitHubModel }) {
  const { isBusy, isRewritten, linked, pending, problem, save } = github;
  const [message, setMessage] = useState("");
  if (!linked) return null;
  if (pending.length === 0) {
    return <p className="gh-note">GitHub is up to date.</p>;
  }
  return (
    <form
      className="gh-form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void save(message).then((isDone) => isDone && setMessage(""));
      }}
    >
      <Files pending={pending} />
      {isRewritten && (
        <p className="gh-note">
          This rewrites all layers. Notes and drawings between them are lost.
        </p>
      )}
      <label>
        Commit message
        <input
          className="setup-field"
          value={message}
          placeholder="Keymap from Wafer Studio"
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => event.stopPropagation()}
        />
      </label>
      {problem && (
        <p className="gh-problem" role="alert">
          {problem.message}
        </p>
      )}
      <Button type="submit" kind="fill" size="m" disabled={isBusy}>
        {isBusy ? "Saving…" : `Save to ${linked.repo.branch} on GitHub`}
      </Button>
    </form>
  );
}

/** From the commit to a file that can be flashed. */
export function BuildState({ build }: { build: Build | "none" | undefined }) {
  if (build === "none") {
    return (
      <p className="gh-note">
        Nothing on GitHub builds this. Check that Actions are switched on.
      </p>
    );
  }
  if (build?.state === "done") {
    return (
      <div className="gh-note" role="status">
        <p>Your firmware is ready. The download needs a GitHub sign-in.</p>
        {build.firmware.map(({ address, name }) => (
          <a
            key={address}
            className="button"
            data-kind="fill"
            data-size="m"
            href={address}
            target="_blank"
            rel="noreferrer"
          >
            <Download size={18} aria-hidden="true" />
            Download {name}
          </a>
        ))}
      </div>
    );
  }
  if (build?.state === "failed") {
    return (
      <p className="gh-problem" role="alert">
        The build stopped{build.failed ? ` at “${build.failed}”` : ""}.{" "}
        <a href={build.address} target="_blank" rel="noreferrer">
          Read why on GitHub
        </a>
      </p>
    );
  }
  return (
    <p className="gh-note" role="status">
      GitHub{" "}
      {build?.state === "running" ? "is building it" : "starts building it"}.
      That takes a few minutes, and you can leave this page.{" "}
      {build && (
        <a href={build.address} target="_blank" rel="noreferrer">
          Watch it
        </a>
      )}
    </p>
  );
}

function SignIn({ github }: { github: GitHubModel }) {
  const {
    canContinue,
    code,
    isBusy,
    known,
    signIn,
    signInWithKey,
    stop,
    wanted,
  } = github;
  const [key, setKey] = useState("");
  const [isKept, setKept] = useState(false);
  const place = known ?? wanted;
  if (code) {
    return (
      <section className="gh-form" role="status">
        <h3>Type this at GitHub</h3>
        <output className="gh-code">{code.code}</output>
        <a
          className="button"
          data-kind="fill"
          data-size="m"
          href={code.address}
          target="_blank"
          rel="noreferrer"
          onClick={() => void navigator.clipboard?.writeText(code.code)}
        >
          Copy it and open GitHub
        </a>
        <Button kind="tinted" size="m" onClick={stop}>
          Stop
        </Button>
      </section>
    );
  }
  const keep = (
    <label className="setup-keep">
      <input
        type="checkbox"
        checked={isKept}
        onChange={(event) => setKept(event.target.checked)}
      />
      Stay signed in on this computer
    </label>
  );
  return (
    <>
      {canContinue && (
        <section className="gh-form">
          <h3>Sign in to save</h3>
          <Button
            kind="fill"
            size="m"
            disabled={isBusy}
            onClick={() => void signIn(isKept)}
          >
            Continue with GitHub
          </Button>
          {keep}
          {installPage() && (
            <p className="gh-note">
              <a href={installPage()} target="_blank" rel="noreferrer">
                Choose what Studio may see
              </a>
            </p>
          )}
        </section>
      )}
      <form
        className="gh-form"
        onSubmit={(event) => {
          event.preventDefault();
          void signInWithKey(key, isKept).then(
            (isDone) => isDone && setKey(""),
          );
        }}
      >
        <h3>{canContinue ? "Or with a key" : "Sign in to save"}</h3>
        <ol>
          <li>
            {place ? (
              <a href={keyPage(place)} target="_blank" rel="noreferrer">
                Make a key at GitHub
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            ) : (
              "Make a key at GitHub"
            )}
            . Everything is filled in, only choose “Only select repositories”
            and {place ? place.name : "yours"}.
          </li>
          <li>Paste it here.</li>
        </ol>
        <label>
          Key
          <input
            className="setup-field"
            type="password"
            autoComplete="off"
            placeholder="github_pat_…"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            onKeyDown={(event) => event.stopPropagation()}
          />
        </label>
        {!canContinue && keep}
        <Button
          type="submit"
          kind={canContinue ? "tinted" : "fill"}
          size="m"
          disabled={isBusy || !key.trim()}
        >
          {isBusy ? "Checking…" : "Sign in"}
        </Button>
      </form>
    </>
  );
}

/** Everything about the config, on a page of its own. */
export function GitHubPage({
  studio,
  onBack,
}: {
  studio: StudioModel;
  onBack: () => void;
}) {
  const { github } = studio;
  const {
    again,
    build,
    commit,
    connect,
    disconnect,
    isBusy,
    isSignedIn,
    keepOwn,
    known,
    linked,
    other,
    problem,
    signOut,
    take,
    wanted,
  } = github;
  const [link, setLink] = useState("");
  const canSave = Boolean(linked?.repo.canWrite && !linked.blocked);
  const needsSignIn = !isSignedIn && (Boolean(linked) || Boolean(wanted));
  return (
    <>
      <header className="head has-back">
        <Button square aria-label="Back" title="Back" onClick={onBack}>
          <ArrowLeft size={18} aria-hidden="true" />
        </Button>
        <div>
          <b>{known ? known.name : "Your config on GitHub"}</b>
          {known && (
            <span>
              {known.owner}, {known.branch}
            </span>
          )}
        </div>
      </header>
      <div className="scroll gh">
        {!known && (
          <form
            className="gh-form"
            onSubmit={(event) => {
              event.preventDefault();
              void connect(link);
            }}
          >
            <label>
              Link
              <input
                className="setup-field"
                value={link}
                placeholder="github.com/you/zmk-config"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                onChange={(event) => setLink(event.target.value)}
                onKeyDown={(event) => event.stopPropagation()}
              />
            </label>
            <Button
              type="submit"
              kind="fill"
              size="m"
              disabled={isBusy || !link.trim()}
            >
              {isBusy ? "Opening…" : "Open"}
            </Button>
          </form>
        )}
        {problem && !canSave && (
          <p className="gh-problem" role="alert">
            {problem.message}
          </p>
        )}
        {problem?.trouble === "conflict" && (
          <Button kind="tinted" size="m" onClick={() => void again()}>
            Read it again
          </Button>
        )}
        {linked && known && linked.paths.length > 1 && (
          <section>
            <h3>Which keymap is this keyboard?</h3>
            <div className="gh-paths" role="radiogroup" aria-label="Keymap">
              {linked.paths.map((path) => (
                <button
                  key={path}
                  type="button"
                  role="radio"
                  aria-checked={path === linked.keymap.path}
                  disabled={isBusy}
                  onClick={() =>
                    void connect(
                      `${known.owner}/${known.name}/tree/${encodeURIComponent(known.branch)}`,
                      path,
                    )
                  }
                >
                  {path}
                </button>
              ))}
            </div>
          </section>
        )}
        {linked?.blocked && (
          <p className="gh-problem" role="alert">
            {linked.blocked}
          </p>
        )}
        {other && (
          <section className="gh-form">
            <h3>Which code around the keys is right?</h3>
            <Button kind="fill" size="m" onClick={() => take()}>
              From GitHub
            </Button>
            <Button kind="tinted" size="m" onClick={keepOwn}>
              From Studio
            </Button>
          </section>
        )}
        {canSave && !other && (
          <section>
            <h3>Save</h3>
            <SaveToGitHub github={github} />
          </section>
        )}
        {commit && canSave && (
          <section>
            <h3>Firmware</h3>
            <BuildState build={build} />
          </section>
        )}
        {needsSignIn && !linked?.blocked && <SignIn github={github} />}
        {isSignedIn && linked && !linked.repo.canWrite && (
          <p className="gh-problem">
            Your sign-in may not write to this repository.
          </p>
        )}
        {(known || isSignedIn) && (
          <section className="gh-end">
            {known && (
              <Button kind="tinted" onClick={disconnect}>
                Use another repository
              </Button>
            )}
            {isSignedIn && (
              <Button kind="tinted" onClick={signOut}>
                Sign out
              </Button>
            )}
          </section>
        )}
      </div>
    </>
  );
}
