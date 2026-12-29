<div align="center">

<img src="public/wafer-mark.png" alt="" width="96" />

# Wafer Studio

**A keyboard configurator for ZMK Studio-enabled keyboards.**

[Open in your browser](https://oleksandrmaslov.github.io/wafer-studio/) ·
[Download for desktop](https://oleksandrmaslov.github.io/wafer-studio/download.html) ·
[Releases](https://github.com/oleksandrmaslov/wafer-studio/releases)

</div>

---

## Why this exists

Setting up a 42-key split with four layers is 168 bindings. Click a key, read a
list, find the action, click it: that is over two hours, which is why people give
up and edit a `.keymap` file by hand.

Wafer Studio is an open editor for every keyboard that runs ZMK Studio, from a
number pad to an 80-key split. It speaks the standard protocol, so it works with
the firmware you have. What it changes is the number of decisions between you and a
finished keyboard.

## What it does

- **Press it to set it.** Choose a key, press the one it should become. Or type a
  whole layer in, key by key.
- **Everything ZMK can do, sorted by what it is for.** Type, layers, mouse,
  computers, lights, the keyboard itself, and whatever you wrote for your own
  firmware. Each way of pressing has a picture. A hold wraps the key and keeps the
  letter that is on it.
- **Layers the way experienced people build them.** A complete set in one step: arrows,
  numbers, symbols and F keys, each on a thumb key that keeps its tap. Or one at a time,
  also for windows and tabs, the mouse, a second alphabet and games. Where the keys sit
  comes from [519 published keymaps](./LAYOUTS.md).
- **Ready-made sets.** Home row holds, brackets, Colemak, Dvorak and Workman. Pointing
  at one shows it on the board.
- **Build combos, macros and tap dances.** Also mod-morphs, your own hold timing,
  conditional layers and knobs. Studio writes the code for your next firmware,
  and you can try the timing with your fingers first.
- **Say what you want, to your own chatbot.** Ask for "arrows where my right hand
  rests" or "a macro with my address". Keys light up on the board, code writes itself
  into the `.keymap` under it, and only you can take and save it. It works with the
  chat app you already use, with the ChatGPT plan you have, with another account of
  yours, or with a model on your computer: see [`assistants/`](./assistants/).
- **See the code.** The `.keymap` stands under the board and follows every change.
  Point at a key in one and it lights up in the other. Your own macros and combos stay
  in it.
- **Find any key.** `/`, then `{` or "volume". The board shows where it is and
  what to hold.
- **Nothing gets lost.** Changes are marked until you save them, every save keeps a
  version, and `.keymap` files can be opened and saved.
- **Test, practise, print.** See which keys arrive, type words made of the keys you
  changed, and put all layers on one page.
- **Speaks your computer's language.** Legends follow the keyboard language and
  the system, so `ß`, `é` or `й` stand where they are typed.

## Connecting

|           | Browser          | Desktop app |
| --------- | ---------------- | ----------- |
| USB       | ✅ Chrome / Edge | ✅          |
| Bluetooth | Linux only       | ✅          |

Browsers expose Web Bluetooth for this on Linux only, which is the entire reason
the desktop build exists. Over USB the web version does everything the desktop
one does.

No keyboard nearby? The first screen has fifteen to try, from ZMK's own files.
`?demo=corne` opens one directly, `?demo=1` the WAFER.

## What needs a new firmware

There are two ways onto a keyboard, and Studio always says which one it is:

|              | Save, at once                          | A new firmware, built and flashed once                                              |
| ------------ | -------------------------------------- | ----------------------------------------------------------------------------------- |
| **What for** | Keys, holds, names and order of layers | All of ZMK: also combos, macros, tap dances, timing, knobs, more layers             |
| **How**      | Over the Studio protocol               | Studio writes the complete `.keymap` with your keys in it. It goes into your config |

That is a limit of ZMK, not of this app: it compiles the second group into constants.

The official protocol does not even tell that there is a combo. For that there is a
small module in [`protocol/`](./protocol/): a keyboard that has it tells Studio its whole
devicetree and which layers are on. It is optional, and the keyboard keeps working with
ZMK Studio. It is tested with real ZMK in simulation, not on a physical keyboard yet.

A firmware also refuses some values. F13 to F24 need two lines in your `.conf`,
and mouse movement, scrolling and external power can only be set in the keymap
file. Studio says so when it happens.

## Development

```sh
npm ci
npm run dev
```

Checks that must pass:

```sh
npx tsc --noEmit
npx eslint src --max-warnings 0
npx prettier --write .
npm run build
```

`design.html` shows the design system live.

### Desktop build

Needs the Rust toolchain, and on Windows the MSVC linker — Rust's default
Windows target links through it, and installing Rust alone is not enough:

```sh
winget install --id Microsoft.VisualStudio.2022.BuildTools \
  --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

Open a new terminal afterwards so the PATH change is picked up, then:

```sh
npm run tauri dev      # or: npm run tauri build
```

A release build needs several GB free — `src-tauri/target` grows large, and a
full disk surfaces as a confusing `LNK1318` linker error rather than an
out-of-space one.

### Cutting a release

Tauri does not cross-compile: a `.dmg` needs macOS, a `.deb` needs Linux, an
`.msi` needs Windows. Pushing a `v*` tag runs
[`.github/workflows/release.yml`](.github/workflows/release.yml), which drafts a
release and builds all three into it.

The download page reads `src/data/release-data.json`, regenerated at build time
from the latest **published** release — drafts are invisible to that endpoint,
and draft assets are not publicly downloadable. So publish first, then rebuild
and redeploy the site.

## Documentation

| File                                                 | What it holds                                              |
| ---------------------------------------------------- | ---------------------------------------------------------- |
| [`DESIGN.md`](./DESIGN.md)                           | The design system: film, movement, surfaces, words         |
| [`UX.md`](./UX.md)                                   | How it works: the scenarios and what happens on the screen |
| [`protocol/`](./protocol/README.md)                  | What the protocol can do, where it ends, and the addition  |
| [`LAYOUTS.md`](./LAYOUTS.md)                         | What people actually build on these keyboards              |
| [`PROTOCOL_PROVENANCE.md`](./PROTOCOL_PROVENANCE.md) | Pinned protocol versions                                   |

`AGENTS.md` holds the working memory behind all of it — why each decision was
made and which have already been tried and reversed — and a few code comments
cite its sections. It is deliberately untracked, along with the rest of the
agent tooling, so it lives only in a working copy. Ask a maintainer for it
before changing anything load-bearing.

## Protocol and attribution

Wafer Studio is a redesign of [ZMK Studio](https://github.com/zmkfirmware/zmk-studio)
and would not exist without it. It pins `@zmkfirmware/zmk-studio-ts-client` at
`0.0.18` and speaks the official protocol as it is. The addition in
[`protocol/`](./protocol/) uses a field that official firmware answers with "not found".

Upstream ZMK Studio code remains under Apache-2.0; the official TypeScript
client is MIT, and so is everything in `protocol/`. See [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE).

**Wafer Studio is an independent product and is not an official ZMK
application.**
