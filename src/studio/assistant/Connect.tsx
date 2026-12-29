// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useRef, useState } from "react";
import { ChevronRight, Download } from "lucide-react";
import { Button } from "../view/kit";
import { ChatGpt } from "./ChatGpt";
import { findDoor } from "./chatgpt";
import apps from "./apps.json";
import { canSignIn, signIn } from "./openrouter";
import { findProposal } from "./proposal";
import {
  ACCOUNTS,
  listModels,
  ProviderError,
  type Account,
  type AccountId,
} from "./providers";
import { Code, Page } from "./setup";
import type { Assistant } from "./useAssistant";
import type { Links } from "./useLinks";

interface Props {
  assistant: Assistant;
  links: Links;
  /** Which one is open at first. */
  first?: AccountId;
  onDone: () => void;
}

type App = (typeof apps)[number] & { code?: string; file?: string };
const APPS = apps as App[];
/** Shown at once. The others are one press away. */
const FIRST = 3;

/**
 * Which chatbot helps is up to the person, and it is always their own: the app
 * they use anyway, an account they have, or a model on their computer. Studio
 * has no account and no server of its own.
 */
export function Connect({ assistant, links, first, onDone }: Props) {
  const [open, setOpen] = useState<string | undefined>(first);
  const [notice, setNotice] = useState<string>();
  const [isLong, setLong] = useState(false);
  const { choice, page, setChoice } = assistant;
  const app = APPS.find(({ id }) => id === open);
  const account = ACCOUNTS.find(({ id }) => id === open);
  const back = () => setOpen(undefined);

  if (app) {
    return (
      <OneApp
        app={app}
        links={links}
        isPreview={Boolean(page)}
        onBack={back}
        onDone={onDone}
      />
    );
  }
  if (open === "chatgpt") {
    return (
      <ChatGpt
        assistant={assistant}
        isPreview={Boolean(page)}
        onBack={back}
        onDone={onDone}
      />
    );
  }
  if (account) {
    return (
      <OneAccount
        account={account}
        assistant={assistant}
        onBack={back}
        onDone={onDone}
      />
    );
  }

  /** A page inside Claude reaches nothing but the Claude of who opened it. */
  const isPreview = Boolean(page);
  const usable = APPS.filter(({ kind }) => kind !== "address" || links.canWeb);
  const shown = isLong ? usable : usable.slice(0, FIRST);

  const disconnect = async () => {
    setChoice(undefined);
    if (choice?.id !== "chatgpt") return;
    const door = await findDoor();
    const isSure =
      door && door !== "refused" && (await door.signOut().catch(() => false));
    setNotice(
      isSure
        ? "Signed out of ChatGPT."
        : "Studio does not use ChatGPT any more, but could not tell it so. Remove Wafer Studio there under Settings, Security and login.",
    );
  };
  return (
    <div className="scroll setup">
      {notice && !choice && (
        <p className="setup-note" role="status">
          {notice}
        </p>
      )}
      {choice && (
        <section className="setup-way">
          <h3>{choice.name} answers here</h3>
          {choice.models.length > 1 && (
            <label className="setup-model">
              Model
              <select
                value={choice.model}
                onChange={(event) =>
                  setChoice({ ...choice, model: event.target.value })
                }
              >
                {choice.models.map((model) => (
                  <option key={model} value={model}>
                    {choice.names?.[model] ?? model}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="setup-do">
            <Button kind="fill" size="m" onClick={onDone}>
              Ask
            </Button>
            <Button onClick={() => void disconnect()}>Disconnect</Button>
          </div>
        </section>
      )}

      {isPreview && (
        <p className="setup-note">
          This is a preview inside Claude. Here only the Claude account of
          whoever opens it can answer. Everything below works in Studio itself.
        </p>
      )}

      <section className="setup-way">
        <h3>The app you chat in</h3>
        <p>
          It sees this keyboard while Studio is open, and what it writes comes
          up here.
        </p>
        <Status links={links} />
        <ul className="setup-list">
          {shown.map(({ id, name }) => (
            <Row key={id} name={name} onOpen={() => setOpen(id)} />
          ))}
          {!isLong && (
            <Row
              name={`${usable.length - FIRST} more apps`}
              onOpen={() => setLong(true)}
            />
          )}
        </ul>
      </section>

      <section className="setup-way">
        <h3>Your account, right here</h3>
        <p>
          You ask in this panel. Questions and your keymap go from this computer
          straight to who you choose.
        </p>
        <ul className="setup-list">
          {page && (
            <Row
              name="Claude, signed in as you"
              note="No key needed on this page"
              onOpen={() => {
                setChoice({
                  id: "page",
                  name: "Claude",
                  key: "",
                  model: "",
                  models: [],
                  isKept: false,
                });
                onDone();
              }}
            />
          )}
          {ACCOUNTS.map(({ id, name }) => (
            <Row
              key={id}
              name={name}
              note={NOTES[id]}
              onOpen={() => setOpen(id)}
            />
          ))}
        </ul>
      </section>

      <AnyChat assistant={assistant} onDone={onDone} />
    </div>
  );
}

const NOTES: Record<AccountId, string> = {
  chatgpt: "Sign in and use the plan you have",
  openrouter: "Sign in, then GPT, Claude, Gemini and more",
  claude: "With your API key",
  openai: "With your API key",
  gemini: "With your API key",
  local: "Ollama, LM Studio. Nothing leaves it",
  other: "Anything that talks like OpenAI",
};

function Row({
  name,
  note,
  onOpen,
}: {
  name: string;
  note?: string;
  onOpen: () => void;
}) {
  return (
    <li>
      <button type="button" onClick={onOpen}>
        <span>
          {name}
          {note && <small>{note}</small>}
        </span>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </li>
  );
}

function Status({ links }: { links: Links }) {
  const { isLocalOn, local, web, webAddress } = links;
  if (!isLocalOn && !webAddress) return null;
  const clients = [...(local?.clients ?? []), ...(web?.clients ?? [])];
  const isThere = local?.state === "connected" || clients.length > 0;
  return (
    <p className="setup-state" role="status">
      <i data-on={isThere ? "" : undefined} />
      {isThere
        ? `Connected${clients.length > 0 ? `: ${clients.join(", ")}` : ""}`
        : local?.isBlocked
          ? "The browser does not let Studio reach this computer. Allow it in the settings of this site, next to the address."
          : "Waiting for your app. Start a chat there and ask about your keyboard."}
    </p>
  );
}

/** Steps for one app, with what to download and what to paste. */
function OneApp({
  app,
  links,
  isPreview,
  onBack,
  onDone,
}: {
  app: App;
  links: Links;
  isPreview: boolean;
  onBack: () => void;
  onDone: () => void;
}) {
  const [folder, setFolder] = useState("");
  const { isLocalOn, local, setLocalOn, setWebOn, webAddress } = links;
  const isWeb = app.kind === "address";
  const needsFolder = Boolean(app.code);
  // JSON and every shell take these, also on Windows.
  const path = `${(folder.trim() || "/path/to/wafer-studio-plugin").replace(/\\/g, "/").replace(/\/$/, "")}/server/index.mjs`;
  const code = app.code?.replace(
    "{path}",
    path.includes(" ") && !app.code.includes('"{path}"') ? `"${path}"` : path,
  );
  const steps = app.steps.filter((step) => step !== "Download the file.");
  const spoken = steps.findIndex((step) => /\bthis\b/i.test(step));
  const codeAt =
    spoken >= 0 ? spoken : steps.findIndex((step) => /Command/.test(step));
  return (
    <Page title={app.name} onBack={onBack}>
      <ol className="setup-steps">
        {app.file && (
          <li>
            {needsFolder
              ? "Download the add-on and unpack it into a folder that can stay. It needs Node 20 or newer."
              : "Download the add-on."}
            {isPreview && <small>You get it in Studio itself.</small>}
            <a
              className="button"
              data-kind="tinted"
              data-size="m"
              hidden={isPreview}
              href={`${import.meta.env.BASE_URL}assistants/${app.file}`}
              download={app.file}
            >
              <Download size={16} aria-hidden="true" />
              {app.file}
            </a>
            {needsFolder && (
              <input
                className="setup-field"
                value={folder}
                placeholder="Where is it? /path/to/wafer-studio-plugin"
                aria-label="Folder of the add-on"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setFolder(event.target.value)}
                onKeyDown={(event) => event.stopPropagation()}
              />
            )}
          </li>
        )}
        {isWeb && (
          <li>
            Make an address. Whoever has it can read your keymap and propose
            changes, so keep it to yourself.
            {webAddress ? (
              <>
                <Code>{webAddress}</Code>
                <Button onClick={() => setWebOn(false)}>Make it void</Button>
              </>
            ) : (
              <Button kind="tinted" size="m" onClick={() => setWebOn(true)}>
                Make an address
              </Button>
            )}
          </li>
        )}
        {steps.map((step, index) => (
          <li key={step}>
            {step}
            {code && index === codeAt && <Code>{code}</Code>}
          </li>
        ))}
        {!isWeb && (
          <li>
            Let it in, here. The browser asks once whether Studio may reach apps
            on this computer.
            <Button
              kind={isLocalOn ? "tinted" : "fill"}
              size="m"
              onClick={() => {
                setLocalOn(!isLocalOn);
                if (!isLocalOn && local?.state === "connected") onDone();
              }}
            >
              {isLocalOn ? "Switch off" : "Let it in"}
            </Button>
            <Status links={links} />
          </li>
        )}
      </ol>
      <p>
        <a href={app.source} target="_blank" rel="noreferrer">
          The guide of {app.name}
        </a>
      </p>
    </Page>
  );
}

/** An account of the person, or a model that runs on their computer. */
function OneAccount({
  account,
  assistant,
  onBack,
  onDone,
}: {
  account: Account;
  assistant: Assistant;
  onBack: () => void;
  onDone: () => void;
}) {
  const [key, setKey] = useState("");
  const [base, setBase] = useState(account.base ?? "");
  const [isKept, setKept] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [isBusy, setBusy] = useState(false);
  const stopper = useRef<AbortController>();
  const { id, name } = account;
  const isOwnPlace = id === "local" || id === "other";
  const hasSignIn = id === "openrouter";

  const connect = async (getKey: (signal: AbortSignal) => Promise<string>) => {
    stopper.current?.abort();
    const control = new AbortController();
    stopper.current = control;
    setBusy(true);
    setProblem(undefined);
    try {
      const found = await getKey(control.signal);
      const place = isOwnPlace
        ? base.trim().replace(/\/(chat\/completions)?\/?$/, "")
        : account.base;
      const called = isOwnPlace && place ? hostOf(place) : name;
      const models = await listModels(
        { id, base: place, name: called },
        found,
        control.signal,
      );
      if (models.length === 0) {
        throw new ProviderError("There is no model that can use tools.");
      }
      assistant.setChoice({
        id,
        name: called,
        key: found,
        base: place,
        model: models[0],
        models,
        isKept,
      });
      onDone();
    } catch (cause) {
      if (control.signal.aborted) return;
      setProblem(
        cause instanceof ProviderError ? cause.message : "That did not work.",
      );
    } finally {
      if (stopper.current === control) setBusy(false);
    }
  };

  return (
    <Page
      title={name}
      onBack={() => {
        stopper.current?.abort();
        onBack();
      }}
    >
      <form
        className="setup-key"
        onSubmit={(event) => {
          event.preventDefault();
          void connect((signal) =>
            hasSignIn && !key.trim()
              ? signIn(signal)
              : Promise.resolve(key.trim()),
          );
        }}
      >
        {hasSignIn && (
          <p>
            One account for the models of many makers. You sign in there and pay
            there, and you can end it there at any time.
          </p>
        )}
        {id === "local" && <LocalHelp />}
        {isOwnPlace && (
          <label className="setup-model">
            Address
            <input
              className="setup-field"
              value={base}
              placeholder="https://api.example.com/v1"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setBase(event.target.value)}
              onKeyDown={(event) => event.stopPropagation()}
            />
          </label>
        )}
        {(!hasSignIn || !canSignIn()) && (
          <label className="setup-model">
            {isOwnPlace ? "Key, if it needs one" : "API key"}
            <input
              className="setup-field"
              type="password"
              value={key}
              autoComplete="off"
              placeholder={account.key?.like}
              onChange={(event) => setKey(event.target.value)}
              onKeyDown={(event) => event.stopPropagation()}
            />
          </label>
        )}
        {id !== "local" && (
          <label className="setup-keep">
            <input
              type="checkbox"
              checked={isKept}
              onChange={(event) => setKept(event.target.checked)}
            />
            Stay connected in this browser
          </label>
        )}
        <Button
          type="submit"
          kind="fill"
          size="m"
          disabled={
            isBusy ||
            (isOwnPlace
              ? !/^https?:\/\/\S/.test(base.trim())
              : !key.trim() && !(hasSignIn && canSignIn()))
          }
        >
          {isBusy
            ? hasSignIn
              ? "Waiting for you there…"
              : "Checking…"
            : hasSignIn && canSignIn()
              ? "Sign in with OpenRouter"
              : "Connect"}
        </Button>
        {problem && <p data-problem="">{problem}</p>}
        {account.key && (
          <p>
            <a href={account.key.from} target="_blank" rel="noreferrer">
              Get a key
            </a>
            .{" "}
            {id === "claude"
              ? "Some Claude plans, such as Max, include credit for it every month."
              : "The subscription of the chat app does not include one."}
          </p>
        )}
        {id === "claude" && (
          <p>
            Anthropic does not let other apps use a Claude plan. To ask with
            yours, connect Claude Desktop or Claude Code instead: they are in
            the list of apps, and Claude then works on this keyboard from there.
          </p>
        )}
      </form>
    </Page>
  );
}

const hostOf = (base: string) => {
  try {
    const { host } = new URL(base);
    return (
      { "localhost:11434": "Ollama", "localhost:1234": "LM Studio" }[host] ??
      host
    );
  } catch {
    return "Your model";
  }
};

/** Both only answer a page when somebody has told them to. */
function LocalHelp() {
  const { origin } = window.location;
  return (
    <>
      <p>
        Ollama answers this page after you started it like this. For LM Studio
        take http://localhost:1234/v1 and switch on Enable CORS in its server
        settings.
      </p>
      <Code>{`OLLAMA_ORIGINS=${origin} ollama serve`}</Code>
    </>
  );
}

function AnyChat({ assistant, onDone }: Pick<Props, "assistant" | "onDone">) {
  const [isCopied, setCopied] = useState(false);
  const [problem, setProblem] = useState<string>();
  return (
    <section className="setup-way">
      <h3>Any other chat</h3>
      <p>
        Copy your keyboard as text, paste it into the chat and say what you
        want. Then paste the answer here.
      </p>
      <Button
        kind="tinted"
        size="m"
        onClick={() =>
          void navigator.clipboard
            .writeText(assistant.forElsewhere(""))
            .then(() => setCopied(true))
            .catch(() => setProblem("The browser did not let Studio copy it."))
        }
      >
        {isCopied ? "Copied" : "Copy my keyboard"}
      </Button>
      <textarea
        className="setup-paste"
        rows={2}
        placeholder="Paste the answer"
        aria-label="Paste the answer"
        value=""
        onChange={(event) => {
          const found = findProposal(event.target.value);
          if (!found) {
            setProblem(
              "There is no proposal in it. Ask the chat to end with the block of JSON or the whole .keymap.",
            );
            return;
          }
          void assistant.run(found.tool, found.input).then((result) => {
            setProblem(result.isError ? result.text : undefined);
            if (!result.isError) onDone();
          });
        }}
        onKeyDown={(event) => event.stopPropagation()}
      />
      {problem && <p data-problem="">{problem}</p>}
    </section>
  );
}
