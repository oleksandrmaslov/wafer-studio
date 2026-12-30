// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* "Continue with ChatGPT", against a stand-in that is as strict as OpenAI. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { openDoor } from "../server/local.mjs";
import { createPlan } from "../server/plan.mjs";
import { createPages } from "../server/pages.mjs";
import { HOME } from "./helpers.mjs";

const PORT = 48400;
const BASE = `http://127.0.0.1:${PORT}`;
const PLACE = { auth: BASE, api: `${BASE}/v1` };
let openai;
let folder;
let file;

before(async () => {
  openai = spawn(process.execPath, [
    fileURLToPath(new URL("openai.mjs", import.meta.url)),
    String(PORT),
  ]);
  await new Promise((resolve) => openai.stdout.once("data", resolve));
});
after(() => openai.kill());
beforeEach(async () => {
  if (folder) rmSync(folder, { recursive: true });
  folder = mkdtempSync(join(tmpdir(), "wafer-plan-"));
  file = join(folder, "chatgpt.json");
  await mode({});
});
after(() => rmSync(folder, { recursive: true, force: true }));

const mode = (what) =>
  fetch(`${BASE}/__mode`, { method: "POST", body: JSON.stringify(what) });
const log = () => fetch(`${BASE}/__log`).then((answer) => answer.json());
const saved = () => JSON.parse(readFileSync(file, "utf8"));
/** What a browser does with the address. */
const visit = (address) => fetch(address).then((answer) => answer.text());
const signIn = (plan, page = "page-1") =>
  plan.signIn(page, { onAddress: (address) => void visit(address) });

test("signs in, registers once, and keeps it for the person alone", async () => {
  const plan = createPlan({ file, ...PLACE });
  assert.deepEqual(await plan.status("page-1"), { isSignedIn: false });
  const status = await signIn(plan);
  assert.deepEqual(status, {
    isSignedIn: true,
    email: "alex@example.com",
    hasPlan: true,
  });
  const { client, host } = saved();
  assert.match(client, /^oaiapp_/);
  assert.match(host, /^urn:uuid:/);
  if (process.platform !== "win32") {
    assert.equal(statSync(file).mode & 0o777, 0o600);
  }
  // The second time it is the same app on the same computer.
  await signIn(plan);
  assert.equal(saved().client, client);
  const asked = (await log()).filter(({ p }) => p.endsWith("/authorize"));
  const [first, second] = asked.slice(-2).map(({ q }) => q);
  assert.equal(first.client_id, "dynamic_agent_client");
  assert.equal(first.agent_name_hint, "Wafer Studio");
  assert.match(
    first.redirect_uri,
    /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/,
  );
  assert.equal(second.client_id, client);
  assert.equal(second.agent_name_hint, undefined);
  assert.equal(second.ext_agent_host_id, host);
  assert.ok(second.id_token_hint);
});

test("only the browser that signed in can use it", async () => {
  const plan = createPlan({ file, ...PLACE });
  await signIn(plan, "mine");
  assert.deepEqual(await plan.status("other"), { isSignedIn: false });
  await assert.rejects(plan.models("other"), { code: "again" });
  await assert.rejects(plan.respond("other", {}), { code: "again" });
  assert.equal((await plan.models("mine")).status, 200);
});

test("takes nothing that is not from ChatGPT, or not for us", async () => {
  const plan = createPlan({ file, ...PLACE });
  await mode({ iss: "https://example.com" });
  await assert.rejects(signIn(plan), { code: "forged" });
  await mode({ decline: true });
  await assert.rejects(signIn(plan), { code: "declined" });
  assert.equal(saved().access, undefined);
  // An answer without our own state is no answer.
  await mode({ state: "guessed" });
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 400);
  await assert.rejects(
    plan.signIn("page-1", {
      onAddress: (address) => void visit(address),
      signal: stop.signal,
    }),
    { code: "declined" },
  );
});

test("says when the plan is not allowed", async () => {
  await mode({ noplan: true });
  const plan = createPlan({ file, ...PLACE });
  assert.equal((await signIn(plan)).hasPlan, false);
  await assert.rejects(plan.models("page-1"), { code: "plan" });
});

test("renews a token once, however many ask", async () => {
  await mode({ short: true });
  const plans = [1, 2, 3].map(() => createPlan({ file, ...PLACE }));
  await signIn(plans[0]);
  await mode({});
  const count = async () =>
    (await log()).filter(({ body }) => body.includes("grant_type=refresh"))
      .length;
  const start = await count();
  const answers = await Promise.all(
    plans.flatMap((plan) => [plan.models("page-1"), plan.models("page-1")]),
  );
  assert.ok(answers.every(({ status }) => status === 200));
  assert.equal((await count()) - start, 1);
});

test("renews when it ended early, and gives up when that is over", async () => {
  const plan = createPlan({ file, ...PLACE });
  await signIn(plan);
  await fetch(`${BASE}/__expire`);
  assert.equal((await plan.models("page-1")).status, 200);
  const { refresh, client } = saved();
  await fetch(`${BASE}/revoke`, {
    method: "POST",
    body: new URLSearchParams({ token: refresh }),
  });
  await fetch(`${BASE}/__expire`);
  await assert.rejects(plan.models("page-1"), { code: "again" });
  assert.equal(saved().access, undefined);
  assert.equal(saved().client, client);
});

test("passes on what is allowed, and never stores", async () => {
  const plan = createPlan({ file, ...PLACE });
  await signIn(plan);
  const answer = await plan.respond("page-1", {
    model: "gpt-6.2-sol",
    instructions: "Be short.",
    input: [{ role: "user", content: "Esc for my pinky" }],
    tools: [],
    temperature: 2,
    store: true,
  });
  assert.equal(answer.status, 200);
  assert.match(await answer.text(), /response\.completed/);
});

test("signs out at OpenAI as well", async () => {
  const plan = createPlan({ file, ...PLACE });
  await signIn(plan);
  assert.deepEqual(await plan.signOut("page-1"), { isSure: true });
  assert.ok((await log()).some(({ p }) => p === "/revoke"));
  assert.equal(saved().refresh, undefined);
  assert.deepEqual(await plan.status("page-1"), { isSignedIn: false });
});

test("works through the door, and not for other websites", async () => {
  const door = await openDoor({
    pages: createPages(),
    plan: createPlan({ file, ...PLACE }),
    version: "0",
    ports: [48410],
  });
  const ask = (what, { origin = HOME, key = "page-1", ...more } = {}) =>
    fetch(`http://127.0.0.1:48410/chatgpt/${what}`, {
      method: "POST",
      headers: { origin, "x-key": key },
      ...more,
    });
  try {
    assert.equal(
      (await ask("status", { origin: "https://evil.com" })).status,
      403,
    );
    const lines = [];
    let rest = "";
    for await (const part of (await ask("sign-in")).body) {
      rest += Buffer.from(part).toString("utf8");
      const all = rest.split("\n");
      rest = all.pop();
      for (const line of all.map((entry) => JSON.parse(entry))) {
        lines.push(line);
        if (line.address) void visit(line.address);
      }
    }
    assert.equal(lines.at(-1).done.email, "alex@example.com");
    assert.ok(!JSON.stringify(lines).includes("at-"), "a page sees no token");
    assert.equal((await (await ask("models")).json()).models.length, 3);
    const refused = await (await ask("models", { key: "x" })).json();
    assert.equal(refused.problem.code, "again");
  } finally {
    door.close();
  }
});
