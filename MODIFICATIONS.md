# Modifications

Wafer Studio is a derivative work of [ZMK Studio](https://github.com/zmkfirmware/zmk-studio),
Copyright 2024 The ZMK Contributors, licensed under the Apache License, Version 2.0.

This file exists to satisfy section 4(b) of that license, which requires
derivative works to carry prominent notices stating that files have been
changed. Source files that accept comments carry that notice in their header:

```
// Modified by Oleksandr Maslov for Wafer Studio, 2026.
// Based on ZMK Studio, licensed under Apache-2.0.
// SPDX-License-Identifier: Apache-2.0
```

Files created for Wafer Studio carry:

```
// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0
```

JSON, TOML, HTML and other formats where a header would be invalid or awkward
are listed below instead.

## Project identity

Wafer Studio is an independent redesign. It is not an official ZMK project, it
is not endorsed by the ZMK Project, and the companies that sponsored upstream
ZMK Studio development do not sponsor it. It speaks the official ZMK Studio RPC
protocol via the upstream `@zmkfirmware/zmk-studio-ts-client` package, which is
consumed unmodified. One question goes beyond it, see `protocol/README.md`.

## Modified files without an in-file header

| File                                                      | Change                                                                                                                                                                                                                                    |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`                                              | Retitled to Wafer Studio; Wafer icon, description, canonical/social metadata and structured data added.                                                                                                                                   |
| `download.html`                                           | Retitled and re-described for Wafer Studio desktop builds.                                                                                                                                                                                |
| `design.html`                                             | Added; entry point for the Wafer design-system page, which has no upstream equivalent.                                                                                                                                                    |
| `package.json`                                            | Version and dependency set adjusted for the Wafer build.                                                                                                                                                                                  |
| `src-tauri/tauri.conf.json`                               | `productName`, `mainBinaryName`, `identifier`, window title, copyright, publisher, license metadata and bundled `resources` changed for Wafer Studio. Identifier moved from `dev.zmk.studio` to `io.github.oleksandrmaslov.wafer-studio`. |
| `src-tauri/Cargo.toml`                                    | Version and dependency versions adjusted.                                                                                                                                                                                                 |
| `.github/workflows/pages.yml`                             | Rewritten to deploy this fork to GitHub Pages.                                                                                                                                                                                            |
| `.github/workflows/release-please.yml`                    | Release token and action version changed for this repository.                                                                                                                                                                             |
| `.github/workflows/release.yml`                           | Added; drafts a release first, then fills it from a runner matrix.                                                                                                                                                                        |
| `NOTICE`                                                  | Wafer Studio attribution prepended. The upstream ZMK Studio notice is retained verbatim below it.                                                                                                                                         |
| `tailwind.config.js`                                      | Extended with the Wafer design tokens.                                                                                                                                                                                                    |
| `src/boards/boards.json`, `src/studio/model/zmkKeys.json` | Added; written by `scripts/build-boards.py` from ZMK (MIT).                                                                                                                                                                               |

## Substantive source changes

The full diff against upstream is `git diff origin/main...HEAD`. In summary:

### Replaced

The editor of ZMK Studio (header, keyboard view, pickers, connect and unlock
dialogs, their stories) was removed. What it did is done by `src/studio/`:

- `src/studio/view/` — the whole interface: start screen, board, layers, key
  panel, sets, changes, versions, test, print, settings.
- `src/studio/model/` — what a key does, independent of the interface: behaviors
  and families, reach of layers, ready-made sets, versions, the languages of
  computers, reading and writing `.keymap` files, what a firmware accepts.
- `src/studio/workshop/` — combos, macros, tap dances, mod-morphs, hold-tap
  timing, conditional layers, knobs and sticky keys, written as devicetree.
- `src/studio/firmware/` — what a keyboard tells about its devicetree, what is in its
  firmware, and what Save and a new firmware can each do.
- `src/studio/github/`, `src/studio/code/patch.ts` — the config on GitHub: reading,
  changing only what changed, one commit, waiting for the build.
- `src-tauri/src/github.rs`, `assistants/server/github.mjs` — two questions to GitHub that
  a web page may not ask itself.
- `src/studio/light/` — the film, the split on the first screen and the springs.
- `src/studio/code/` — the files of a keyboard: what stands around the keymap, the
  checks, the difference between two versions, and the Code view.
- `src/studio/assistant/` — the assistant: its tools, the panel, the providers and
  the connection to chats outside.
- `src-tauri/src/plan.rs`, `chatgpt.rs` — Continue with ChatGPT in the desktop app.
- `src-tauri/src/links.rs`, `src/tauri/links.ts` — links open in the browser.
- `signin.html` — where OpenRouter sends people back to after they signed in.
- `src/studio/useStudio.ts`, `useEditor.ts`, `useConnection.ts`, `useHistory.ts`,
  `useTest.ts` — state, editing, connection, undo, test.

### Adapted from upstream

- `src/App.tsx`, `src/main.tsx` — start the new view with the same transports.
- `src-tauri/src/transport/gatt.rs`, `src-tauri/Cargo.toml` — bluest 0.7, because the
  one before does not compile with current Rust on Linux. A larger first window.
- `src/behaviors/parameters.ts`, `src/rpc/logging.ts`, `vite.config.ts`,
  `scripts/generate-release-data.js` — adjusted for the above.
- `.github/workflows/release.yml` — also adds the files for Claude and ChatGPT to
  the draft release.
- `src/AboutModal.tsx`, `src/GenericModal.tsx`, `src/DownloadPage.tsx` —
  restyled; About gained a licence and attribution section and a disclaimer over
  the upstream sponsor logos.

### New in Wafer Studio

- `protocol/` — a module for ZMK that lets a keyboard tell its devicetree, and a
  keyboard in simulation to test it. MIT. Three files are shortened from cormoran's fork
  of ZMK (MIT). `zephyr/module.yml` makes it usable from a `west.yml`.
- `src/rpc/connection.ts`, `wire.ts` — the connection of the official client (MIT), with
  the one field that it does not know.
- `src/boards/` — fifteen keyboards to try. All but WAFER come from ZMK's own
  devicetree files through `scripts/build-boards.py`.
- `src/design-system/` — the tokens and the live design page.
- `assistants/` — the MCP server, the plugin for ChatGPT, Codex and Claude, and a
  relay for chats on the web.
- `src/keyboard/alphaLayouts.ts`, `keymapDraft.ts`, `mirror.ts`,
  `typeThrough.ts`, `src/behaviors/actionCatalog.ts`, `behaviorKinds.ts` — parts
  of the editing model.
- `src/rpc/mockTransport.ts`, `mockFixtures.ts` — a keyboard that only exists in
  the browser. It refuses what the real firmware refuses.
- `e2e/`, `playwright.config.ts`, `vitest.config.ts`, `.github/workflows/ci.yml` — the
  tests.
- `src/NotFoundPage.tsx`, `404.html` — the page for a wrong address.
- `src/WaferMark.tsx`, `src/design.tsx` — branding and the design-system page.

## Trademarks

Apache-2.0 grants no trademark rights. "ZMK" and the ZMK marks belong to the ZMK
Project; the sponsor logos shown in the About dialog belong to their respective
companies and appear only as an attribution of upstream support.
