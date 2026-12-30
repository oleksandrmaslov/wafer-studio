// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* Keymaps as people write them: in pieces, with macros, for keyboards of their own. */
import { describe, expect, it } from "vitest";
import { entryOf } from "../entry";
import { isEntry } from "./entry";
import { gather, readManifest, type Files } from "./files";
import { NotALayout, readLayout } from "./layout";
import { readLicence } from "./licence";
import { boardName, readKeys, readPictures, writeKeys } from "./picture";

function filesOf(
  texts: Record<string, string>,
  outside: Record<string, string> = {},
): Files {
  const all = new Map(Object.entries({ ...texts, ...outside }));
  return {
    names: new Set(Object.keys(texts)),
    text: async (path) => all.get(path),
    outside: async (name) =>
      Object.keys(outside).find((path) => path.endsWith(`/${name}`)),
  };
}

const LETTERS = [
  "Q W E R T Y U I O P",
  "A S D F G H J K L SEMI",
  "Z X C V B N M COMMA DOT FSLH",
].map((row) => row.split(" "));
const row = (keys: string[]) => keys.map((name) => `&kp ${name}`).join(" ");
const keymap = (...layers: string[]) =>
  `/ { keymap { compatible = "zmk,keymap"; ${layers
    .map((keys, at) => `layer_${at} { bindings = <${keys}>; };`)
    .join("\n")} }; };`;
const BASE = `${LETTERS.map(row).join("\n")} &mo 1 &kp SPACE &kp ENTER &kp TAB`;
const NAV = `${"&trans ".repeat(30)} &trans &none &kp LS(TAB) &bt BT_CLR`;

describe("a keymap", () => {
  it("is read in the words of the gallery", async () => {
    const found = await readLayout(
      filesOf({ "config/cradio.keymap": keymap(BASE, NAV) }),
      "config/cradio.keymap",
    );
    expect(found).toMatchObject({ board: "cradio", letters: "QWERTY" });
    expect(found.layers[0][1]).toMatch(/^14 1a 08 .* mo:1 2c 28 2b$/);
    expect(found.layers[1][1]).toMatch(/- \. kp:207002b bt:0:0$/);
  });

  it("is put together from files here and in other repositories", async () => {
    const far = "//urob/zmk-helpers/main/include/zmk-helpers/helper.h";
    const files = filesOf(
      {
        "config/cradio.keymap": `
          #include <behaviors.dtsi>
          #include <zmk-helpers/helper.h>
          #include "parts/home.dtsi"
          ${keymap(BASE.replace("&kp A", "&hm LSHFT A"), NAV)}`,
        "config/parts/home.dtsi": `
          #pragma once
          #include "home.dtsi"
          MAKE(hm, &kp, &kp)`,
        // Has the name of one of ZMK, and is not meant.
        "config/parts/behaviors.dtsi": "#error",
      },
      {
        [far]: `
          #define MAKE(NAME, HOLD, TAP) / { behaviors { NAME: NAME { \\
            compatible = "zmk,behavior-hold-tap"; bindings = <HOLD>, <TAP>; }; }; };`,
      },
    );
    const found = await readLayout(files, "config/cradio.keymap");
    expect(found.layers[0][1].split(" ")[10]).toBe("mt:700e1:70004");
    expect(found.parts).toEqual([
      "config/cradio.keymap",
      far,
      "config/parts/home.dtsi",
    ]);
  });

  it("can have several versions, one for each switch", async () => {
    const files = filesOf({
      "config/cradio.keymap": `
        #if defined(ALPHAS_DVORAK)
          #define TOP &kp SQT
        #elifndef PLAIN
          #define TOP &kp Q
        #endif
        ${keymap(BASE.replace("&kp Q", "TOP"), NAV)}`,
    });
    const top = async (...defines: string[]) =>
      (
        await readLayout(files, "config/cradio.keymap", { defines })
      ).layers[0][1].slice(0, 2);
    expect(await top()).toBe("14");
    expect(await top("ALPHAS_DVORAK")).toBe("34");
  });

  it("goes on when a macro ends in the name of another one", async () => {
    const whole = await gather(
      filesOf({
        "a.keymap": `
          #define FIRST SECOND
          #define SECOND(x) x x
          #define CALL(macro, ...) macro(__VA_ARGS__)
          #define TWO a, b
          #define JOIN(x, y) x ## y
          FIRST (one) CALL(JOIN, TWO)`,
      }),
      "a.keymap",
    );
    expect(whole?.text.replace(/\s+/g, " ").trim()).toBe("one one ab");
  });

  it("says why it is not in the gallery", async () => {
    const why = (text: string, name = "config/cradio.keymap") =>
      readLayout(filesOf({ [name]: text }), name).then(
        () => "",
        (error: unknown) => {
          expect(error).toBeInstanceOf(NotALayout);
          return (error as Error).message;
        },
      );
    expect(await why("")).toBe("There are no layers in it.");
    expect(await why(keymap(BASE))).toBe("It has only one layer.");
    expect(await why(keymap("&kp A &kp B", "&kp C &kp D"))).toBe(
      "Studio has no picture of this keyboard with 2 keys.",
    );
  });
});

describe("a keyboard of their own", () => {
  // Five more keys at the end than any that Studio has.
  const COUNT = 39;
  const attrs = Array.from({ length: COUNT }, (_, at) => {
    const turn = at === COUNT - 1 ? "(-1500)" : "0";
    return `<&key_physical_attrs 100 100 ${(at % 10) * 100} ${Math.floor(at / 10) * 100} ${turn} 0 0>`;
  }).join(", ");
  const PICTURE = `/ { one: one { compatible = "zmk,physical-layout";
    display-name = "Mine"; keys = ${attrs}; }; };`;
  const more = " &none".repeat(COUNT - 34);

  it("is drawn from what its firmware says", async () => {
    const found = await readLayout(
      filesOf({
        "boards/shields/mine/mine.overlay": "/ { kscan0 { }; };",
        "boards/shields/mine/mine-layouts.dtsi": PICTURE,
        "config/mine.keymap": keymap(BASE + more, NAV + more),
      }),
      "config/mine.keymap",
    );
    expect(found.board).toBeUndefined();
    expect(found.letters).toBe("QWERTY");
    expect(found.drawn?.block.slice(0, 3)).toEqual([0, 1, 2]);
    expect(readKeys(found.drawn!.keys)).toHaveLength(COUNT);
    expect(found.parts).toContain("boards/shields/mine/mine-layouts.dtsi");
  });

  it("keeps its shape in few words", async () => {
    const [{ keys }] = await readPictures(
      filesOf({ "a.dtsi": PICTURE }),
      "a.dtsi",
    );
    expect(keys[COUNT - 1].r).toBe(-1500);
    expect(writeKeys(keys)).toMatch(/^0 0,100 0,.*,800 300 100 100 -1500$/);
    expect(readKeys(writeKeys(keys))).toEqual(keys);
  });

  it("has the same name in all its files", () => {
    const names = [
      "config/totem.keymap",
      "x/totem-layouts.dtsi",
      "x/totem_left.overlay",
    ];
    expect(new Set(names.map(boardName))).toEqual(new Set(["totem"]));
  });
});

describe("what is around a keymap", () => {
  it("knows the modules of a config", () => {
    expect(
      readManifest(`
manifest:
  defaults:
    revision: v0.3
  remotes:
    - name: zmkfirmware
      url-base: https://github.com/zmkfirmware
    - name: urob
      url-base: https://github.com/urob # his own
  projects:
    - name: zmk
      remote: zmkfirmware
      import: app/west.yml
    - name: zmk-helpers
      remote: urob
      revision: "2f1a"
    - name: other
      url: https://github.com/some/other.git
  self:
    path: config`),
    ).toEqual([
      { repo: "urob/zmk-helpers", branch: "2f1a" },
      { repo: "some/other", branch: "v0.3" },
    ]);
  });

  it("does not take a licence for granted", () => {
    const mit = `MIT License\n\nCopyright (c) 2024 Ada\n\nPermission is hereby granted, free of charge, to`;
    expect(readLicence(mit, "")).toEqual({ name: "MIT", whose: "2024 Ada" });
    expect(readLicence(undefined, "// a keymap")).toBeUndefined();
    expect(readLicence("All rights reserved", "")).toBeUndefined();
    expect(
      readLicence(undefined, "// SPDX-License-Identifier: MIT")?.name,
    ).toBe("MIT");
    // The licence of the repository says no, whatever a copied line says.
    expect(
      readLicence(
        "GNU GENERAL PUBLIC LICENSE",
        "// SPDX-License-Identifier: MIT",
      ),
    ).toBeUndefined();
  });
});

describe("what somebody adds", () => {
  it("is what the form writes, and nothing else", async () => {
    const file = "config/cradio.keymap";
    const found = await readLayout(
      filesOf({ [file]: keymap(BASE, NAV) }),
      file,
    );
    const at = "0".repeat(40);
    const entry = entryOf({ repo: "ada/zmk-config", file, at }, found);
    expect(isEntry(entry)).toBe(true);
    expect(isEntry({ ...entry, title: "Ada" })).toBe(true);
    expect(isEntry({ ...entry, title: "<b>Ada</b>" })).toBe(false);
    expect(isEntry({ ...entry, licence: "MIT" })).toBe(false);
    expect(isEntry({ ...entry, file: "../../x.keymap" })).toBe(false);
    expect(isEntry({ ...entry, repo: "ada" })).toBe(false);
    expect(isEntry({ ...entry, more: 1 })).toBe(false);
  });
});
