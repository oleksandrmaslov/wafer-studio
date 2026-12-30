// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * A stand-in for auth.openai.com and api.openai.com, as their documents describe
 * them: node assistants/test/openai.mjs [port]. For tests only.
 */
import { createServer } from "node:http";
import {
  createHash,
  generateKeyPairSync,
  sign,
  randomBytes,
} from "node:crypto";
const PORT = Number(process.argv[2] ?? 5400),
  ME = `http://127.0.0.1:${PORT}`;
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const jwk = {
  ...publicKey.export({ format: "jwk" }),
  kid: "k1",
  alg: "RS256",
  use: "sig",
};
const b = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
const jwt = (c) => {
  const t = `${b({ alg: "RS256", kid: "k1" })}.${b(c)}`;
  return `${t}.${sign("RSA-SHA256", Buffer.from(t), privateKey).toString("base64url")}`;
};
const log = [];
let mode = {};
const codes = new Map(),
  good = new Set(),
  refresh = new Map();
let n = 0;
const read = async (r) => {
  let s = "";
  for await (const p of r) s += p;
  return s;
};
const J = (s, c, o) =>
  s.writeHead(c, { "content-type": "application/json" }).end(JSON.stringify(o));
createServer(async (q, s) => {
  const u = new URL(q.url, ME);
  const p = u.pathname;
  const body = q.method === "POST" ? await read(q) : "";
  if (p === "/__mode") {
    mode = JSON.parse(body);
    return J(s, 200, {});
  }
  if (p === "/__log") return J(s, 200, log);
  if (p === "/__expire") {
    good.clear();
    return J(s, 200, {});
  }
  log.push({
    p,
    q: Object.fromEntries(u.searchParams),
    body: body.slice(0, 200000),
    auth: q.headers.authorization,
  });
  if (p === "/.well-known/jwks.json") return J(s, 200, { keys: [jwk] });
  if (p === "/.well-known/openid-configuration")
    return J(s, 200, { revocation_endpoint: `${ME}/revoke` });
  if (p === "/revoke") {
    refresh.delete(new URLSearchParams(body).get("token"));
    return s.writeHead(200).end();
  }
  if (p === "/api/accounts/authorize") {
    const a = Object.fromEntries(u.searchParams),
      back = new URL(a.redirect_uri);
    if (mode.decline) {
      back.searchParams.set("error", "access_denied");
    } else {
      const code = randomBytes(9).toString("hex"),
        isNew = a.client_id === "dynamic_agent_client",
        client = isNew ? `oaiapp_${++n}` : a.client_id;
      codes.set(code, { ...a, client });
      back.searchParams.set("code", code);
      if (isNew) back.searchParams.set("client_id", client);
    }
    back.searchParams.set("state", mode.state ?? a.state);
    return s.writeHead(302, { location: back.href }).end();
  }
  if (p === "/api/accounts/oauth/token") {
    const f = Object.fromEntries(new URLSearchParams(body));
    const give = (c, nonce, scope) => {
      const access = `at-${randomBytes(6).toString("hex")}`,
        rt = `rt-${randomBytes(6).toString("hex")}`;
      good.add(access);
      refresh.set(rt, { c, scope });
      return J(s, 200, {
        access_token: access,
        refresh_token: rt,
        token_type: "Bearer",
        expires_in: mode.short ? 1 : 3600,
        scope,
        ...(nonce && {
          id_token: jwt({
            iss: mode.iss ?? ME,
            aud: c,
            exp: Date.now() / 1e3 + 3600,
            nonce,
            sub: "user-1",
            email: "alex@example.com",
          }),
        }),
      });
    };
    if (f.grant_type === "refresh_token") {
      const r = refresh.get(f.refresh_token);
      if (!r) return J(s, 400, { error: { code: "refresh_token_reused" } });
      refresh.delete(f.refresh_token);
      return give(r.c, undefined, r.scope);
    }
    const c = codes.get(f.code);
    codes.delete(f.code);
    const ok =
      c &&
      c.client === f.client_id &&
      c.redirect_uri === f.redirect_uri &&
      f.resource === `${ME}/v1` &&
      createHash("sha256").update(f.code_verifier).digest("base64url") ===
        c.code_challenge;
    if (!ok) return J(s, 400, { error: "invalid_grant" });
    return give(c.client, c.nonce, mode.noplan ? "openid email" : c.scope);
  }
  if (!good.has((q.headers.authorization ?? "").slice(7)))
    return J(s, 401, { detail: "no" });
  if (p === "/v1/models")
    return J(s, 200, {
      models: [
        {
          slug: "gpt-6.2-sol",
          display_name: "GPT-6.2 Sol",
          visibility: "list",
        },
        { slug: "hidden", display_name: "x", visibility: "hide" },
        {
          slug: "gpt-6.2-mini",
          display_name: "GPT-6.2 mini",
          visibility: "list",
        },
      ],
    });
  if (p === "/v1/responses") {
    const r = JSON.parse(body);
    if (
      r.store !== false ||
      r.stream !== true ||
      !Array.isArray(r.input) ||
      r.input.some((x) => x.role === "system") ||
      r.temperature !== undefined
    )
      return J(s, 400, {
        error: {
          code: "subscription_sharing_unsupported_capability",
          param: "?",
        },
      });
    if (mode.limit === "before")
      return J(s, 429, {
        error: {
          code: "subscription_sharing_usage_limit_exceeded",
          message: "limit",
        },
      });
    s.writeHead(200, { "content-type": "text/event-stream" });
    const e = (t, o) =>
      s.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...o })}\n\n`);
    if (mode.limit === "during") {
      e("response.created", {});
      e("response.failed", {
        response: {
          error: {
            code: "subscription_sharing_usage_limit_exceeded",
            message: "limit",
          },
        },
      });
      return s.end();
    }
    if (mode.cut) {
      e("response.created", {});
      return s.end();
    }
    const last = r.input.at(-1);
    const output =
      last.type === "function_call_output"
        ? [
            {
              type: "message",
              role: "assistant",
              content: [
                {
                  type: "output_text",
                  text: "Look at the board, your pinky has Escape.",
                },
              ],
            },
          ]
        : [
            {
              type: "reasoning",
              id: "r1",
              encrypted_content: "zzz",
              summary: [],
            },
            {
              type: "function_call",
              id: "f1",
              call_id: "c1",
              name: "propose_keys",
              arguments: JSON.stringify({
                title: "Esc on Caps",
                keys: [{ layer: 0, key: 12, binding: "&kp ESC" }],
              }),
            },
          ];
    e("response.created", {});
    if (output[0].type === "message")
      for (const w of output[0].content[0].text.split(/(?<= )/)) {
        e("response.output_text.delta", { delta: w });
        await new Promise((r) => setTimeout(r, 20));
      }
    e("response.completed", { response: { status: "completed", output } });
    return s.end();
  }
  s.writeHead(404).end();
}).listen(PORT, "127.0.0.1", () => console.log("openai stand-in", PORT));
