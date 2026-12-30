// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* "Continue with GitHub": what the add-on passes on, and what it does not. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { askGitHub, isQuestion } from "../server/github.mjs";
import { openDoor } from "../server/local.mjs";
import { createPages } from "../server/pages.mjs";
import { HOME } from "./helpers.mjs";

const PORT = 48420;
const seen = [];
let github;

before(async () => {
  github = createServer(async (request, response) => {
    let body = "";
    for await (const part of request) body += part;
    seen.push({ body, headers: request.headers, path: request.url });
    response
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ user_code: "WDJB-MJHT" }));
  });
  await new Promise((resolve) => github.listen(PORT, "127.0.0.1", resolve));
});
after(() => github.close());

test("two questions, and nothing else a page sends along", async () => {
  assert.ok(isQuestion("code"));
  assert.ok(isQuestion("token"));
  for (const other of ["", "there", "toString", "__proto__", "../user"]) {
    assert.ok(!isQuestion(other), other);
  }
  const answer = await askGitHub(
    "code",
    { client_id: "Iv1.a", client_secret: "no", scope: "repo", device_code: 5 },
    `http://127.0.0.1:${PORT}`,
  );
  assert.equal(answer.user_code, "WDJB-MJHT");
  const { body, headers, path } = seen.at(-1);
  assert.equal(path, "/login/device/code");
  assert.equal(body, "client_id=Iv1.a");
  assert.equal(headers.accept, "application/json");
});

test("only pages of Studio may ask", async () => {
  const door = await openDoor({
    pages: createPages(),
    ports: [48421],
    version: "0",
  });
  const ask = (what, origin, method = "POST") =>
    fetch(`http://127.0.0.1:48421/github/${what}`, {
      headers: origin ? { origin } : {},
      method,
    }).then(({ status }) => status);
  try {
    assert.equal(await ask("there", HOME), 204);
    assert.equal(await ask("there", "https://evil.example"), 403);
    assert.equal(await ask("there"), 403);
    assert.equal(await ask("user", HOME), 404);
    assert.equal(await ask("code", HOME, "GET"), 405);
  } finally {
    door.close();
  }
});
