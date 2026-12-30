// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * A stand-in for GitHub, with the calls that Studio makes and the same rules: what
 * is private is "not found", a key may only read, a branch only moves forward, a
 * web page may talk to the API and not to the sign-in.
 *
 *   node assistants/test/github.mjs 5500 folder-with-a-config
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

const hash = (kind, text) =>
  createHash("sha1")
    .update(`${kind} ${Buffer.byteLength(text)}\0`)
    .update(text)
    .digest("hex");

export function startGitHub(port, files, { isPrivate = false } = {}) {
  const blobs = new Map();
  const trees = new Map();
  const commits = [];
  const keep = (text) => {
    const sha = hash("blob", text);
    blobs.set(sha, text);
    return sha;
  };
  const keepTree = (entries) => {
    const sha = hash("tree", JSON.stringify([...entries]));
    trees.set(sha, entries);
    return sha;
  };
  const commit = (message, tree, parents) => {
    const sha = hash("commit", JSON.stringify([message, tree, parents]));
    commits.push({ message, parents, sha, tree });
    return sha;
  };
  const world = {
    commits,
    /** What people may do here, by their key. */
    keys: new Map([
      ["reader", "read"],
      ["writer", "write"],
    ]),
    head: "",
    log: [],
    run: undefined,
    device: { answers: [], tokens: [] },
    treeOf: (sha) => trees.get(commits.find((one) => one.sha === sha).tree),
    textOf: (path) => blobs.get(world.treeOf(world.head).get(path)),
    /** Somebody else changes a file. */
    write(path, text) {
      const next = new Map(world.treeOf(world.head)).set(path, keep(text));
      world.head = commit("by hand", keepTree(next), [world.head]);
    },
  };
  world.head = commit(
    "first",
    keepTree(
      new Map(Object.entries(files).map(([path, text]) => [path, keep(text)])),
    ),
    [],
  );

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://github");
    let raw = "";
    for await (const part of request) raw += part;
    const send = (status, body, headers = {}) =>
      response
        .writeHead(status, { "content-type": "application/json", ...headers })
        .end(JSON.stringify(body));

    // The sign-in: no word for a web page, as at the real one.
    if (url.pathname.startsWith("/login/")) {
      world.log.push([url.pathname, raw]);
      if (request.method === "OPTIONS") return send(404, {});
      const form = raw.startsWith("{")
        ? JSON.parse(raw)
        : Object.fromEntries(new URLSearchParams(raw));
      if (url.pathname === "/login/device/code") {
        return send(200, {
          device_code: "device-1",
          user_code: "WDJB-MJHT",
          verification_uri: "https://github.com/login/device",
          expires_in: 900,
          interval: 1,
        });
      }
      if (form.grant_type === "refresh_token") {
        return send(
          200,
          form.refresh_token === "again-1"
            ? {
                access_token: "writer",
                expires_in: 28800,
                refresh_token: "again-2",
              }
            : { error: "bad_refresh_token" },
        );
      }
      return send(
        200,
        world.device.answers.shift() ?? { error: "authorization_pending" },
      );
    }

    const open = { "access-control-allow-origin": "*" };
    if (request.method === "OPTIONS") {
      return response
        .writeHead(204, {
          ...open,
          "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE",
          "access-control-allow-headers": "Authorization, Content-Type",
        })
        .end();
    }
    const key = request.headers.authorization?.replace(/^Bearer /, "");
    const may = key ? world.keys.get(key) : isPrivate ? undefined : "look";
    world.log.push([request.method, url.pathname, key]);
    const say = (status, body) => send(status, body, open);
    if (key && !may) return say(401, { message: "Bad credentials" });
    if (!may) return say(404, { message: "Not Found" });
    const path = decodeURIComponent(url.pathname).replace(
      /^\/repos\/alex\/zmk-config/,
      "",
    );
    if (path.startsWith("/repos/")) return say(404, { message: "Not Found" });
    const body = raw ? JSON.parse(raw) : {};
    if (request.method !== "GET" && may !== "write") {
      return say(403, { message: "Resource not accessible" });
    }
    if (path === "") {
      return say(200, {
        default_branch: "main",
        name: "zmk-config",
        owner: { login: "alex" },
        permissions: { push: may === "write" },
        private: isPrivate,
      });
    }
    if (path === "/git/ref/heads/main") {
      return say(200, { object: { sha: world.head } });
    }
    const blob = /^\/git\/blobs\/(\w+)$/.exec(path)?.[1];
    if (blob) {
      const text = Buffer.from(blobs.get(blob)).toString("base64");
      return say(200, { content: text.replace(/(.{60})/g, "$1\n") });
    }
    const tree = /^\/git\/trees\/(\w+)$/.exec(path)?.[1];
    if (tree) {
      return say(200, {
        tree: [
          { path: "config", sha: "0", type: "tree" },
          ...[...world.treeOf(tree)].map(([name, sha]) => ({
            path: name,
            sha,
            type: "blob",
          })),
        ],
      });
    }
    if (path === "/git/trees") {
      const next = new Map(world.treeOf(body.base_tree));
      for (const { content, path: name } of body.tree) {
        next.set(name, keep(content));
      }
      return say(201, { sha: keepTree(next) });
    }
    if (path === "/git/commits") {
      const sha = commit(body.message, body.tree, body.parents);
      return say(201, {
        html_url: `https://github.com/alex/zmk-config/commit/${sha}`,
        sha,
      });
    }
    if (path === "/git/refs/heads/main") {
      const next = commits.find(({ sha }) => sha === body.sha);
      if (next?.parents[0] !== world.head || body.force) {
        return say(422, { message: "Update is not a fast forward" });
      }
      world.head = body.sha;
      return say(200, { object: { sha: world.head } });
    }
    if (path === "/actions/runs") {
      const isHere =
        world.run && url.searchParams.get("head_sha") === world.head;
      return say(200, { workflow_runs: isHere ? [world.run] : [] });
    }
    if (/^\/actions\/runs\/\d+\/artifacts$/.test(path)) {
      return say(200, {
        artifacts: [{ expired: false, id: 9, name: "firmware" }],
      });
    }
    if (/^\/actions\/runs\/\d+\/jobs$/.test(path)) {
      return say(200, {
        jobs: [
          {
            conclusion: "failure",
            html_url: "https://github.com/alex/zmk-config/actions/runs/7/job/1",
            name: "build",
            steps: [
              { conclusion: "success", name: "Checkout" },
              { conclusion: "failure", name: "West Build (corne)" },
            ],
          },
        ],
      });
    }
    say(404, { message: "Not Found" });
  });
  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () =>
      resolve({ ...world, close: () => server.close(), port, world }),
    ),
  );
}

export function readFolder(folder) {
  const files = {};
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (entry.isDirectory()) walk(path);
      else {
        files[relative(folder, path).replaceAll("\\\\", "/")] = readFileSync(
          path,
          "utf8",
        );
      }
    }
  };
  walk(folder);
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [, , port, folder, kind] = process.argv;
  const { world } = await startGitHub(Number(port), readFolder(folder), {
    isPrivate: kind === "private",
  });
  // Orders for the tests, one JSON per line.
  process.stdin.on("data", (data) => {
    for (const line of String(data).split("\n").filter(Boolean)) {
      const order = JSON.parse(line);
      if (order.write) world.write(...order.write);
      if ("run" in order) world.run = order.run;
      if (order.answer) world.device.answers.push(order.answer);
      const { head, commits, log } = world;
      const text = order.read ? world.textOf(order.read) : undefined;
      console.log(
        JSON.stringify({
          commits: commits.length,
          head,
          log: log.length,
          message: commits.find(({ sha }) => sha === head).message,
          text,
        }),
      );
    }
  });
  console.log("there");
}
