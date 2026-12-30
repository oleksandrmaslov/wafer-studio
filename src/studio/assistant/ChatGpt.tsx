// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Download } from "lucide-react";
import { Button } from "../view/kit";
import {
  findDoor,
  isDesktop,
  planModels,
  USAGE,
  type Door,
  type PlanStatus,
} from "./chatgpt";
import { ProviderError } from "./problem";
import { Code, Page } from "./setup";
import type { Assistant } from "./useAssistant";

/*
 * OpenAI wants its own logo on this button, and gives it out as two files:
 * https://developers.openai.com/siwc/ui-ux-guidelines. Put them next to this one
 * as `chatgpt-logo-white.svg` and `chatgpt-logo-black.svg` and they are there.
 * Without them the words are alone.
 */
const LOGOS = import.meta.glob<string>("./chatgpt-logo-*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});
const WHITE = LOGOS["./chatgpt-logo-white.svg"];
/** For the light button of the dark theme. */
const BLACK = LOGOS["./chatgpt-logo-black.svg"];

const SEEN = "wafer.plan-seen";

/** The notice about the plan comes once. */
function wasSeen(): boolean {
  try {
    return Boolean(localStorage.getItem(SEEN));
  } catch {
    return false;
  }
}

export const ManageUsage = () => (
  <a href={USAGE} target="_blank" rel="noreferrer">
    Manage usage
  </a>
);

interface Props {
  assistant: Assistant;
  /** A page inside Claude reaches no program on the computer. */
  isPreview: boolean;
  onBack: () => void;
  onDone: () => void;
}

type Found =
  | { is: "looking" }
  | { is: "nowhere" }
  | { is: "refused" }
  | { is: "here"; door: Door; status: PlanStatus };

/** Signing in with ChatGPT, to ask with the plan the person already has. */
export function ChatGpt({ assistant, isPreview, onBack, onDone }: Props) {
  const [found, setFound] = useState<Found>({ is: "looking" });
  const [isBusy, setBusy] = useState(false);
  const [isNew, setNew] = useState(false);
  const [problem, setProblem] = useState<string>();
  const stopper = useRef<AbortController>();
  const { setChoice } = assistant;

  const look = useCallback(async () => {
    setFound({ is: "looking" });
    const door = await findDoor();
    if (!door) return setFound({ is: "nowhere" });
    if (door === "refused") return setFound({ is: "refused" });
    try {
      setFound({ is: "here", door, status: await door.status() });
    } catch {
      setFound({ is: "nowhere" });
    }
  }, []);

  useEffect(() => {
    if (!isPreview) void look();
    return () => stopper.current?.abort();
  }, [isPreview, look]);

  const use = async (door: Door) => {
    const models = await planModels(door);
    if (models.length === 0) {
      throw new ProviderError("ChatGPT offers no model for your plan here.");
    }
    setChoice({
      id: "chatgpt",
      name: "ChatGPT",
      key: "",
      model: models[0].slug,
      models: models.map(({ slug }) => slug),
      names: Object.fromEntries(models.map(({ slug, name }) => [slug, name])),
      // There is no secret in it.
      isKept: true,
    });
  };

  const run = async (work: (signal: AbortSignal) => Promise<void>) => {
    const control = new AbortController();
    stopper.current = control;
    setBusy(true);
    setProblem(undefined);
    try {
      await work(control.signal);
    } catch (cause) {
      if (control.signal.aborted) return;
      setProblem(
        cause instanceof ProviderError ? cause.message : "That did not work.",
      );
    } finally {
      setBusy(false);
    }
  };

  const signIn = (door: Door) =>
    run(async (signal) => {
      const status = await door.signIn(signal);
      setFound({ is: "here", door, status });
      if (!status.hasPlan) return;
      await use(door);
      if (wasSeen()) onDone();
      else setNew(true);
    });

  const page = (children: ReactNode) => (
    <Page
      title={isNew ? "You’re using your ChatGPT plan" : "Use your ChatGPT plan"}
      onBack={onBack}
    >
      {children}
      {problem && (
        <p data-problem="" role="alert">
          {problem}
        </p>
      )}
    </Page>
  );

  if (isPreview) {
    return page(<p>This works in Studio itself, not in the preview.</p>);
  }

  if (isNew) {
    return page(
      <>
        <p>
          What you ask here counts toward your plan. You can set a limit for
          Studio in ChatGPT.
        </p>
        <div className="setup-do">
          <Button
            kind="fill"
            size="m"
            onClick={() => {
              try {
                localStorage.setItem(SEEN, "1");
              } catch {
                // Then it comes again.
              }
              onDone();
            }}
          >
            Got it
          </Button>
          <ManageUsage />
        </div>
      </>,
    );
  }

  if (found.is === "looking") {
    return page(<p role="status">Looking for Studio on this computer…</p>);
  }

  if (found.is === "refused") {
    return page(
      <>
        <p>
          The browser does not let Studio reach this computer. Allow it in the
          settings of this site, next to the address.
        </p>
        <Button kind="tinted" size="m" onClick={() => void look()}>
          Look again
        </Button>
      </>,
    );
  }

  if (found.is === "nowhere") {
    return page(
      <>
        <p>
          ChatGPT shares your plan with programs, not with websites. One of
          these is enough.
        </p>
        <ul className="setup-steps" data-any="">
          <li>
            <b>The Studio app</b>
            <a
              className="button"
              data-kind="tinted"
              data-size="m"
              href={`${import.meta.env.BASE_URL}download.html`}
            >
              <Download size={16} aria-hidden="true" />
              Get the app
            </a>
          </li>
          <li>
            <b>The add-on for the browser</b>
            Unpack it and run this in its folder. It needs Node 20 or newer.
            <a
              className="button"
              data-kind="tinted"
              data-size="m"
              href={`${import.meta.env.BASE_URL}assistants/wafer-studio-plugin.zip`}
              download="wafer-studio-plugin.zip"
            >
              <Download size={16} aria-hidden="true" />
              wafer-studio-plugin.zip
            </a>
            <Code>node server/index.mjs --studio</Code>
            <Button kind="fill" size="m" onClick={() => void look()}>
              It is running
            </Button>
          </li>
        </ul>
      </>,
    );
  }

  const { door, status } = found;
  if (status.isSignedIn && status.hasPlan) {
    return page(
      <>
        <p>Signed in{status.email ? ` as ${status.email}` : ""}.</p>
        <div className="setup-do">
          <Button
            kind="fill"
            size="m"
            disabled={isBusy}
            onClick={() =>
              void run(async () => {
                await use(door);
                onDone();
              })
            }
          >
            Ask with it
          </Button>
          <ManageUsage />
        </div>
      </>,
    );
  }

  return page(
    <>
      <p>
        {status.isSignedIn
          ? "You are signed in, but Studio may not use your plan. Sign in again and allow it there."
          : "It counts toward your plan, and that has to be one for other apps, such as Plus or Pro."}
      </p>
      <Button
        kind="fill"
        size="m"
        disabled={isBusy}
        onClick={() => void signIn(door)}
      >
        {WHITE && BLACK && !isBusy && (
          <picture>
            <source srcSet={BLACK} media="(prefers-color-scheme: dark)" />
            <img src={WHITE} alt="" width={18} height={18} />
          </picture>
        )}
        {isBusy ? "Waiting for you there…" : "Continue with ChatGPT"}
      </Button>
      <p>
        {isDesktop()
          ? "The sign-in stays in a file on this computer."
          : "The sign-in stays with the add-on, in a file on this computer. This page never sees it."}
      </p>
    </>,
  );
}
