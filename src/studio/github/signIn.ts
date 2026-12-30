// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { invoke } from "@tauri-apps/api/core";
import { PORTS } from "../assistant/link";
import { GitHubError, type Place } from "./api";

/*
 * Two ways to let Studio write.
 *
 * - A key for one repository. The person makes it on a page of GitHub that has
 *   everything filled in. It works everywhere and needs nobody else.
 * - "Continue with GitHub". The person types a short code there. GitHub needs no
 *   secret of ours for that, but it does not answer web pages, so a program next
 *   to the page has to pass the question on: the desktop app, or the add-on. It
 *   only exists in a build that has a registered GitHub App.
 */
const CLIENT: string | undefined = import.meta.env.VITE_GITHUB_CLIENT_ID;
/** The name of the app in its address, for choosing the repositories. */
const APP: string | undefined = import.meta.env.VITE_GITHUB_APP;

export interface Session {
  token: string;
  /** Stays when the browser is closed. */
  isKept: boolean;
  /** Only with "Continue with GitHub". */
  refresh?: string;
  until?: number;
}

const SLOT = "wafer.github";

export function readSession(): Session | undefined {
  for (const store of [() => sessionStorage, () => localStorage]) {
    try {
      const raw = store().getItem(SLOT);
      if (raw) return JSON.parse(raw) as Session;
    } catch {
      // Private windows have no storage. Then people sign in again.
    }
  }
  return undefined;
}

export function storeSession(session: Session | undefined) {
  try {
    sessionStorage.removeItem(SLOT);
    localStorage.removeItem(SLOT);
    if (session) {
      (session.isKept ? localStorage : sessionStorage).setItem(
        SLOT,
        JSON.stringify(session),
      );
    }
  } catch {
    // It lasts as long as the page.
  }
}

/** GitHub's page for a new key, with the least that is needed. */
export function keyPage(place: Place): string {
  const query = new URLSearchParams({
    name: "Wafer Studio",
    description: `Saves the keymap to ${place.owner}/${place.name}`.slice(
      0,
      1000,
    ),
    target_name: place.owner,
    expires_in: "90",
    contents: "write",
    actions: "read",
  });
  return `https://github.com/settings/personal-access-tokens/new?${query}`;
}

export const installPage = () =>
  APP && `https://github.com/apps/${APP}/installations/new`;

// ---- Continue with GitHub --------------------------------------------------------

type Question = "code" | "token";
type Answer = Record<string, string | number | undefined>;
type Messenger = (
  what: Question,
  body: Record<string, string>,
) => Promise<Answer>;

const isDesktop = () => "__TAURI_INTERNALS__" in window;

const viaDesktop: Messenger = (what, body) =>
  invoke<Answer>("github_ask", { what, body });

const viaAddOn =
  (port: number): Messenger =>
  async (what, body) => {
    const response = await fetch(`http://127.0.0.1:${port}/github/${what}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(String(response.status));
    return (await response.json()) as Answer;
  };

/** Who can ask GitHub for us. Undefined: nobody, so only a key works. */
export async function findMessenger(): Promise<Messenger | undefined> {
  if (!CLIENT) return undefined;
  if (isDesktop()) return viaDesktop;
  for (const port of PORTS) {
    try {
      const answer = await fetch(`http://127.0.0.1:${port}/github/there`, {
        method: "POST",
        signal: AbortSignal.timeout(800),
      });
      if (answer.ok) return viaAddOn(port);
    } catch {
      // Nobody at this door.
    }
  }
  return undefined;
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

const sessionFrom = (answer: Answer, isKept: boolean): Session => ({
  token: String(answer.access_token),
  isKept,
  refresh: answer.refresh_token ? String(answer.refresh_token) : undefined,
  until: answer.expires_in
    ? Date.now() + Number(answer.expires_in) * 1000
    : undefined,
});

/** Shows a code, and waits until the person has typed it at GitHub. */
export async function continueWithGitHub(
  ask: Messenger,
  {
    isKept,
    onCode,
    signal,
  }: {
    isKept: boolean;
    onCode: (code: string, address: string) => void;
    signal: AbortSignal;
  },
): Promise<Session> {
  const client_id = CLIENT ?? "";
  const start = await ask("code", { client_id });
  if (!start.device_code || !start.user_code) {
    throw new GitHubError("GitHub did not start the sign-in. Try again later.");
  }
  onCode(String(start.user_code), String(start.verification_uri));
  let pause = Number(start.interval ?? 5);
  const end = Date.now() + Number(start.expires_in ?? 900) * 1000;
  while (Date.now() < end) {
    await wait(pause * 1000, signal);
    const answer = await ask("token", {
      client_id,
      device_code: String(start.device_code),
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    });
    if (answer.access_token) return sessionFrom(answer, isKept);
    if (answer.error === "slow_down")
      pause = Number(answer.interval ?? pause + 5);
    else if (answer.error === "access_denied") {
      throw new GitHubError("Nothing was connected.");
    } else if (answer.error !== "authorization_pending") break;
  }
  throw new GitHubError("The code is too old now. Start again.");
}

const EARLY_MS = 5 * 60_000;

/** The same sign-in, renewed when it is about to end. */
export async function renewed(session: Session): Promise<Session> {
  if (!session.refresh || !session.until) return session;
  if (session.until - EARLY_MS > Date.now()) return session;
  const ask = await findMessenger();
  const answer = await ask?.("token", {
    client_id: CLIENT ?? "",
    grant_type: "refresh_token",
    refresh_token: session.refresh,
  });
  if (!answer?.access_token) {
    throw new GitHubError(
      "Your GitHub sign-in has ended. Sign in again.",
      "sign-in",
    );
  }
  return sessionFrom(answer, session.isKept);
}
