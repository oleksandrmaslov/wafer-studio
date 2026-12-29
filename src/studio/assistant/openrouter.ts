// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { ProviderError } from "./providers";

/*
 * "Sign in with OpenRouter": one account for the models of many makers. It is
 * made for pages without a server. The person signs in there, in a window of its
 * own so that the keyboard stays connected here, and OpenRouter makes a key that
 * belongs to them. They can take it back there at any time.
 */

const letters = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** Only where a window can come back to: not in the desktop app. */
export const canSignIn = () =>
  /^https?:$/.test(window.location.protocol) &&
  !("__TAURI_INTERNALS__" in window) &&
  typeof BroadcastChannel !== "undefined" &&
  Boolean(window.crypto?.subtle);

export async function signIn(signal: AbortSignal): Promise<string> {
  const verifier = letters(crypto.getRandomValues(new Uint8Array(32)));
  // Opened at once. After waiting for anything the browser would block it.
  const side = window.open(
    "about:blank",
    "wafer-signin",
    "width=520,height=760",
  );
  if (!side) {
    throw new ProviderError(
      "The browser did not open the window. Allow it for this page and try again.",
    );
  }
  const print = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  const address = new URL("https://openrouter.ai/auth");
  address.searchParams.set(
    "callback_url",
    new URL(`${import.meta.env.BASE_URL}signin.html`, window.location.origin)
      .href,
  );
  address.searchParams.set("code_challenge", letters(new Uint8Array(print)));
  address.searchParams.set("code_challenge_method", "S256");
  side.location.href = address.href;

  const code = await new Promise<string>((resolve, reject) => {
    const channel = new BroadcastChannel("wafer-signin");
    const stop = (end: () => void) => {
      channel.close();
      end();
    };
    channel.onmessage = ({ data }: MessageEvent<{ code?: unknown }>) => {
      const { code: found } = data ?? {};
      stop(() =>
        typeof found === "string" && found
          ? resolve(found)
          : reject(new ProviderError("Nothing was connected.")),
      );
    };
    signal.addEventListener("abort", () =>
      stop(() => reject(new ProviderError("Nothing was connected."))),
    );
  });

  const response = await fetch("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal,
    body: JSON.stringify({
      code,
      code_verifier: verifier,
      code_challenge_method: "S256",
    }),
  }).catch(() => undefined);
  const { key } = (await response?.json().catch(() => ({}))) as {
    key?: string;
  };
  if (!response?.ok || !key) {
    throw new ProviderError(
      "OpenRouter did not finish the sign-in. Try again.",
    );
  }
  return key;
}
