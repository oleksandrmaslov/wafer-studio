// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * "Continue with GitHub" for Studio in a browser. GitHub signs people in with a
 * short code that they type there, and needs no secret of ours for that. Only, it
 * does not answer web pages. So this passes two questions on, to two addresses
 * that are fixed, and keeps nothing.
 */
const SITE = process.env.WAFER_GITHUB ?? "https://github.com";
const PATHS = {
  code: "/login/device/code",
  token: "/login/oauth/access_token",
};
/** What GitHub needs for them. Everything else stays here. */
const FIELDS = ["client_id", "device_code", "grant_type", "refresh_token"];

export function isQuestion(what) {
  return Object.hasOwn(PATHS, what);
}

export async function askGitHub(what, body, site = SITE) {
  const form = new URLSearchParams();
  for (const field of FIELDS) {
    if (typeof body?.[field] === "string") form.set(field, body[field]);
  }
  const response = await fetch(`${site}${PATHS[what]}`, {
    method: "POST",
    headers: { accept: "application/json" },
    body: form,
    signal: AbortSignal.timeout(20_000),
  });
  return response.json();
}
