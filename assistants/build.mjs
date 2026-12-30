// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * Makes the add-ons that people install, without any dependency:
 *
 *   node assistants/build.mjs         all of it, in assistants/dist/
 *   node assistants/build.mjs tools   only the copy of the tools for the server
 *
 *   dist/wafer-studio.mcpb            Claude Desktop, one double click
 *   dist/wafer-studio-plugin.zip      everything else: the server, and around it
 *                                     a plugin and the list that offers it
 *
 * Vite runs this with every build of the site and serves both from there. So it
 * says nothing, and it can run twice at the same time: all of it is put together
 * in memory, and a file is there whole or not at all.
 */
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { zip } from "./zip.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = join(here, "..");
const read = (...path) => readFileSync(join(...path));
const readJson = (...path) => JSON.parse(read(...path));
const asJson = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);

/** There is one list of tools, in the page. */
const TOOLS = read(root, "src/studio/assistant/tools.json");

/** Writes only what is new, and never leaves half a file for somebody to read. */
function put(path, bytes) {
  try {
    if (readFileSync(path).equals(bytes)) return;
  } catch {
    // It is not there yet.
  }
  const draft = `${path}.${process.pid}`;
  writeFileSync(draft, bytes);
  renameSync(draft, path);
}

/** The server as it is, with the version of the Studio it comes with. */
function server(version) {
  const files = {
    "server/tools.json": TOOLS,
    "server/LICENSE": read(root, "LICENSE"),
    "server/board.html": read(here, "server/board.html"),
    "server/package.json": asJson({
      ...readJson(here, "server/package.json"),
      version,
    }),
  };
  for (const name of readdirSync(join(here, "server"))) {
    if (name.endsWith(".mjs"))
      files[`server/${name}`] = read(here, "server", name);
  }
  return files;
}

function bundle(version) {
  const info = readJson(here, "server/package.json");
  const { tools } = JSON.parse(TOOLS);
  return {
    ...server(version),
    "icon.png": read(root, "public/icon-512.png"),
    "manifest.json": asJson({
      manifest_version: "0.3",
      name: info.name,
      display_name: "Wafer Studio",
      version,
      description:
        "Change the keymap of your ZMK keyboard by talking about it.",
      long_description:
        'Works with the keyboard that is open in Wafer Studio, in the browser or in the desktop app. The chat reads the keymap and proposes a change, and you see it on the board. You take it, and you save it.\n\nOpen Wafer Studio, connect the keyboard, open Ask, pick your app under "The app you chat in", and press "Let it in".',
      author: { name: info.author, url: "https://github.com/oleksandrmaslov" },
      repository: {
        type: "git",
        url: "https://github.com/oleksandrmaslov/wafer-studio.git",
      },
      homepage: info.homepage,
      support: "https://github.com/oleksandrmaslov/wafer-studio/issues",
      icon: "icon.png",
      server: {
        type: "node",
        entry_point: "server/index.mjs",
        mcp_config: {
          command: "node",
          args: ["${__dirname}/server/index.mjs"],
        },
      },
      tools: tools.map(({ name, description }) => ({ name, description })),
      prompts_generated: true,
      keywords: info.keywords,
      license: info.license,
      compatibility: {
        platforms: ["darwin", "win32", "linux"],
        runtimes: { node: info.engines.node },
      },
    }),
  };
}

function plugin(version) {
  const files = {
    ...server(version),
    "assets/icon.png": read(root, "public/icon-512.png"),
    // The folder offers itself, so that nobody needs this repository for it.
    ".agents/plugins/marketplace.json": asJson({
      name: "wafer",
      interface: { displayName: "Wafer" },
      plugins: [
        {
          name: "wafer-studio",
          source: { source: "local", path: "./" },
          policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
          category: "Productivity",
        },
      ],
    }),
    ".claude-plugin/marketplace.json": asJson({
      name: "wafer",
      description: "Wafer Studio for assistants",
      owner: { name: "Oleksandr Maslov" },
      plugins: [{ name: "wafer-studio", source: "./" }],
    }),
  };
  const from = join(here, "plugin");
  for (const entry of readdirSync(from, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath ?? entry.path, entry.name);
    files[relative(from, path).split(sep).join("/")] =
      entry.name === "plugin.json"
        ? asJson({ ...readJson(path), version })
        : read(path);
  }
  return files;
}

const pack = (files) =>
  zip(
    Object.keys(files)
      .sort()
      .map((name) => ({ name, bytes: files[name] })),
  );

/** The server gets a copy, for when it runs from this folder. */
export const copyTools = () => put(join(here, "server/tools.json"), TOOLS);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  copyTools();
  if (process.argv[2] !== "tools") {
    const { version } = readJson(root, "package.json");
    const dist = join(here, "dist");
    mkdirSync(dist, { recursive: true });
    put(join(dist, "wafer-studio.mcpb"), pack(bundle(version)));
    put(join(dist, "wafer-studio-plugin.zip"), pack(plugin(version)));
  }
}
