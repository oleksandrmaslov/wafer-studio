// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * "Continue with ChatGPT": people use the plan they already have, in Studio.
 *
 * OpenAI offers this to open source apps that run on the computer of the person
 * (https://developers.openai.com/siwc/token-sharing-open-source). The sign-in
 * ends at an address of this computer, so a website cannot do it alone. This
 * does it for the page: it signs in, keeps what it gets in a file that only the
 * person can read, renews it, and passes requests on. A page never sees a token.
 */
import {
  createHash,
  createPublicKey,
  randomBytes,
  randomUUID,
  verify,
} from "node:crypto";
import { once } from "node:events";
import {
  mkdir,
  open,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const AUTH = "https://auth.openai.com";
const API = "https://api.openai.com/v1";
/** This is the name of the app until the person has their own registration. */
const NEW = "dynamic_agent_client";
const PLAN = "chatgpt.tokens.use.direct";
const SCOPE = `openid profile email offline_access resource.invoke ${PLAN}`;
const NAME = "Wafer Studio";
/** Renewed this long before it ends. */
const EARLY_MS = 5 * 60_000;
const SIGN_IN_MS = 10 * 60_000;
const LOCK_MS = 30_000;
/** Browsers that may use this sign-in. The oldest one goes first. */
const MOST_PAGES = 5;
/** Everything else is refused there, or none of the page's business. */
const FIELDS = ["model", "instructions", "input", "tools", "include"];

/** What went wrong, for people, and what the page can do about it. */
export class PlanError extends Error {
  constructor(message, code, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const again = () =>
  new PlanError("ChatGPT is not signed in any more. Sign in again.", "again");

export function planFile(env = process.env, platform = process.platform) {
  const home =
    platform === "win32"
      ? env.APPDATA ?? join(homedir(), "AppData", "Roaming")
      : platform === "darwin"
        ? join(homedir(), "Library", "Application Support")
        : env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
  return join(home, "wafer-studio", "chatgpt.json");
}

const secret = (bytes = 32) => randomBytes(bytes).toString("base64url");
const print = (text) => createHash("sha256").update(text).digest("base64url");

export function createPlan({ file = planFile(), auth = AUTH, api = API } = {}) {
  const tokenAt = `${auth}/api/accounts/oauth/token`;

  // ---- The file ---------------------------------------------------------------------

  async function read() {
    try {
      return JSON.parse(await readFile(file, "utf8"));
    } catch {
      return {};
    }
  }

  /** Whole or not at all, and only for the person. */
  async function write(record) {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const draft = `${file}.${process.pid}.${randomUUID()}`;
    await writeFile(draft, JSON.stringify(record, null, 2), { mode: 0o600 });
    await rename(draft, file);
  }

  /** Each chat has a server of its own, and a token can be renewed only once. */
  async function alone(work) {
    const lock = `${file}.lock`;
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    for (;;) {
      try {
        await (await open(lock, "wx")).close();
        break;
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        const age = await stat(lock).then(
          ({ mtimeMs }) => Date.now() - mtimeMs,
          () => 0,
        );
        if (age > LOCK_MS) await rm(lock, { force: true });
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
    }
    try {
      return await work();
    } finally {
      await rm(lock, { force: true });
    }
  }

  // ---- Tokens -----------------------------------------------------------------------

  async function ask(url, fields) {
    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        body: new URLSearchParams(fields),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new PlanError(
        "OpenAI cannot be reached. Check your connection and try again.",
        "away",
        503,
      );
    }
    const body = await response.json().catch(() => ({}));
    if (response.ok) return body;
    const code = body.error?.code ?? body.error;
    if (response.status >= 500) {
      throw new PlanError("OpenAI has a problem. Try again.", "away", 503);
    }
    throw new PlanError(
      `OpenAI refused it${typeof code === "string" ? `: ${code}` : ""}.`,
      typeof code === "string" ? code : "refused",
    );
  }

  /** Whose it is. Throws when the token is not from OpenAI, or not for us. */
  async function identify(token, clientId, nonce) {
    const [head, claims, signature] = String(token).split(".");
    const part = (text) =>
      JSON.parse(Buffer.from(text ?? "", "base64url").toString("utf8"));
    const { alg, kid } = part(head);
    const said = part(claims);
    const { keys = [] } = await fetch(`${auth}/.well-known/jwks.json`, {
      signal: AbortSignal.timeout(15_000),
    }).then((response) => response.json());
    const key = keys.find((entry) => entry.kid === kid);
    const isReal =
      alg === "RS256" &&
      key &&
      verify(
        "RSA-SHA256",
        Buffer.from(`${head}.${claims}`),
        createPublicKey({ key, format: "jwk" }),
        Buffer.from(signature ?? "", "base64url"),
      );
    const isOurs =
      said.iss === auth &&
      [said.aud].flat().includes(clientId) &&
      said.exp * 1000 > Date.now() - 60_000 &&
      said.nonce === nonce &&
      said.sub;
    if (!isReal || !isOurs) {
      throw new PlanError("The answer was not from ChatGPT.", "forged");
    }
    return said;
  }

  /** A token that still works, renewed when it has to be. */
  async function token({ isStale = false } = {}) {
    const now = await read();
    if (!now.access) throw again();
    const isFresh = (record) => record.until - EARLY_MS > Date.now();
    if (isFresh(now) && !isStale) return now.access;
    return alone(async () => {
      const record = await read();
      if (!record.refresh) throw again();
      // Another one was faster.
      if (record.access !== now.access && isFresh(record)) return record.access;
      let next;
      try {
        next = await ask(tokenAt, {
          grant_type: "refresh_token",
          client_id: record.client,
          refresh_token: record.refresh,
          resource: api,
        });
      } catch (error) {
        if (error.code === "away" || error.code === "invalid_client") {
          throw error;
        }
        await write(signedOut(record));
        throw again();
      }
      await write({ ...record, ...fromAnswer(next, record) });
      return next.access_token;
    });
  }

  const fromAnswer = (answer, before = {}) => ({
    access: answer.access_token,
    refresh: answer.refresh_token ?? before.refresh,
    id: answer.id_token ?? before.id,
    until: Date.now() + (answer.expires_in ?? 3600) * 1000,
    scopes: answer.scope?.split(" ") ?? before.scopes ?? SCOPE.split(" "),
  });

  /** The registration stays, so that the next sign-in is the same app. */
  const signedOut = ({ client, host, email, subject }) => ({
    client,
    host,
    email,
    subject,
  });

  // ---- For the page -----------------------------------------------------------------

  const knows = (record, page) =>
    Boolean(page) && (record.pages ?? []).includes(print(page));

  async function status(page) {
    const record = await read();
    if (!record.access || !knows(record, page)) return { isSignedIn: false };
    return {
      isSignedIn: true,
      email: record.email,
      hasPlan: record.scopes.includes(PLAN),
    };
  }

  /** Only for the browser that signed in, not for any page on this computer. */
  async function letIn(page) {
    const record = await read();
    if (!record.access || !knows(record, page)) throw again();
    if (!record.scopes.includes(PLAN)) {
      throw new PlanError(
        "ChatGPT is signed in, but your plan is not allowed for Studio. Sign in again and allow it.",
        "plan",
        403,
      );
    }
  }

  /**
   * Tells the page where to send the person, then waits for them to come back
   * to this computer.
   */
  async function signIn(page, { onAddress, signal }) {
    if (!page) throw new PlanError("This page has no name.", "page");
    let record = await read();
    if (!record.host) {
      record = { ...record, host: `urn:uuid:${randomUUID()}` };
      await write(record);
    }
    const state = secret();
    const nonce = secret();
    const verifier = secret(48);

    const door = createServer();
    door.listen(0, "127.0.0.1");
    await once(door, "listening");
    const back = `http://127.0.0.1:${door.address().port}/auth/callback`;
    const query = new URLSearchParams({
      client_id: record.client ?? NEW,
      ext_agent_host_id: record.host,
      response_type: "code",
      redirect_uri: back,
      scope: SCOPE,
      resource: api,
      state,
      nonce,
      code_challenge: print(verifier),
      code_challenge_method: "S256",
    });
    if (!record.client) query.set("agent_name_hint", NAME);
    if (record.id) query.set("id_token_hint", record.id);

    const limit = AbortSignal.any(
      [signal, AbortSignal.timeout(SIGN_IN_MS)].filter(Boolean),
    );
    try {
      onAddress(`${auth}/api/accounts/authorize?${query}`);
      const answer = await comingBack(door, state, limit);
      if (answer.get("error")) {
        throw new PlanError("Nothing was connected.", "declined");
      }
      const client = answer.get("client_id") ?? record.client;
      if (!client || client === NEW) {
        throw new PlanError("ChatGPT did not finish the sign-in.", "half");
      }
      if (record.client && client !== record.client) {
        throw new PlanError("The answer was for another app.", "forged");
      }
      const got = await ask(tokenAt, {
        grant_type: "authorization_code",
        client_id: client,
        code: answer.get("code") ?? "",
        code_verifier: verifier,
        redirect_uri: back,
        resource: api,
      });
      const who = await identify(got.id_token, client, nonce);
      const me = print(page);
      await alone(async () => {
        // Another account starts anew: what the last one allowed is not its.
        const others =
          record.subject === who.sub ? (await read()).pages ?? [] : [];
        await write({
          host: record.host,
          ...fromAnswer(got),
          client,
          email: who.email,
          subject: who.sub,
          pages: [me, ...others.filter((entry) => entry !== me)].slice(
            0,
            MOST_PAGES,
          ),
        });
      });
    } finally {
      door.close();
      door.closeAllConnections();
    }
    return status(page);
  }

  function comingBack(door, state, signal) {
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () =>
        reject(new PlanError("Nothing was connected.", "declined")),
      );
      door.on("request", (request, response) => {
        const url = new URL(request.url, "http://127.0.0.1");
        const isIt =
          url.pathname === "/auth/callback" &&
          url.searchParams.get("state") === state;
        response.writeHead(isIt ? 200 : 404, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "referrer-policy": "no-referrer",
        });
        if (!isIt) return response.end();
        response.end(DONE, () => resolve(url.searchParams));
      });
    });
  }

  async function signOut(page) {
    const record = await read();
    if (!knows(record, page)) return { isSure: true };
    let isSure = !record.refresh;
    if (record.refresh) {
      isSure = await fetch(`${auth}/.well-known/openid-configuration`, {
        signal: AbortSignal.timeout(15_000),
      })
        .then((response) => response.json())
        .then(({ revocation_endpoint: at }) =>
          ask(at, {
            token: record.refresh,
            token_type_hint: "refresh_token",
            client_id: record.client,
          }),
        )
        .then(
          () => true,
          () => false,
        );
    }
    await write(signedOut(record));
    return { isSure };
  }

  const call = async (path, options = {}) => {
    const send = async (access) =>
      fetch(`${api}${path}`, {
        ...options,
        headers: {
          ...(options.body && { "content-type": "application/json" }),
          authorization: `Bearer ${access}`,
        },
      }).catch((error) => {
        if (options.signal?.aborted) throw error;
        throw new PlanError("OpenAI cannot be reached.", "away", 503);
      });
    const response = await send(await token());
    // It can end early, for example when the person has disconnected the app.
    return response.status === 401
      ? send(await token({ isStale: true }))
      : response;
  };

  /** The answers of OpenAI as they are. Only the token is added here. */
  async function models(page) {
    await letIn(page);
    return call("/models");
  }

  async function respond(page, body, signal) {
    await letIn(page);
    return call("/responses", {
      method: "POST",
      signal,
      body: JSON.stringify({
        ...Object.fromEntries(
          FIELDS.filter((name) => name in body).map((name) => [
            name,
            body[name],
          ]),
        ),
        store: false,
        stream: true,
      }),
    });
  }

  return { status, signIn, signOut, models, respond };
}

const DONE = `<!doctype html><meta charset="utf-8"><title>Back to Wafer Studio</title>
<meta name="color-scheme" content="light dark"><body style="font:16px system-ui;margin:40px">
<p>You can close this window and go back to Studio.</p>
<script>history.replaceState(null,"","/");setTimeout(()=>window.close(),300)</script>`;
