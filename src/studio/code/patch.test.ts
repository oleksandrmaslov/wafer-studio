// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * A .keymap on GitHub belongs to somebody. One changed key may change one line of
 * it, and no change may change nothing.
 */
import { readFileSync } from "node:fs";
import type { Keymap } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { describe, expect, it } from "vitest";
import { createBoardFixture } from "../../boards";
import { buildCatalog } from "../model/intent";
import { readKeymapFile, writeKeymapFile } from "../model/keymapFile";
import { aroundConfig } from "./beside";
import { diffLines } from "./diff";
import type { Files } from "./files";
import { patchConf, patchKeymap } from "./patch";

const { behaviors } = createBoardFixture("corne");
const catalog = buildCatalog(
  Object.fromEntries(behaviors.map((behavior) => [behavior.id, behavior])),
);
const SPACE = { behaviorId: catalog.press!, param1: 0x7002c, param2: 0 };

/** The ways people write the same three keys on two layers. */
const STYLES: Record<string, string> = {
  plain: `#include <behaviors.dtsi>
#include <dt-bindings/zmk/keys.h>

/ {
    keymap {
        compatible = "zmk,keymap";

        // letters
        base {
            bindings = <&kp A &kp B &mo 1>;
        };
        upper {
            bindings = <&kp N1 &trans &trans>;
        };
    };
};
`,
  "names, tabs and drawings": `#include <behaviors.dtsi>
#include <dt-bindings/zmk/keys.h>

#define BASE 0
#define UP 1

/ {
\tkeymap {
\t\tcompatible = "zmk,keymap";
\t\tbase_layer {
\t\t\tdisplay-name = "Base";
// ╭─────┬─────┬─────╮
// │  A  │  B  │ UP  │
// ╰─────┴─────┴─────╯
\t\t\tbindings = <
\t\t\t\t&kp A   &kp B   &mo UP
\t\t\t>;
\t\t};
\t\tupper_layer {
\t\t\tdisplay-name = "Up";
\t\t\tbindings = <
\t\t\t\t&kp N1  &trans  &trans
\t\t\t>;
\t\t};
\t};
};
`,
  "all in one line": `#include <behaviors.dtsi>
#include <dt-bindings/zmk/keys.h>
/ { keymap { compatible = "zmk,keymap"; a { bindings = <&kp A &kp B &mo 1>; }; b { bindings = <&kp N1 &trans &trans>; }; }; };
`,
  "with what Studio does not know": `#include <behaviors.dtsi>
#include <dt-bindings/zmk/keys.h>

/ {
    macros {
        hi: hi {
            compatible = "zmk,behavior-macro";
            #binding-cells = <0>;
            bindings = <&kp H &kp I>;
        };
    };

    keymap {
        compatible = "zmk,keymap";
        base { bindings = <&kp A &hi &mo 1>; }; /* mine */
        upper { bindings = <&kp N1 &trans &trans>; };
    };
};
`,
};

/** Opens a file like Studio does, changes keys, and writes it back. */
function change(source: string, change: (keymap: Keymap) => void) {
  const empty = { behaviorId: 0, param1: 0, param2: 0 };
  const guess = (count: number) => ({
    layers: Array.from({ length: 2 }, (_, id) => ({
      id,
      name: "",
      bindings: Array.from({ length: count }, () => empty),
    })),
    availableLayers: 0,
    maxLayerNameLength: 30,
  });
  const read = readKeymapFile(source, guess(3), catalog, 3);
  const keymap: Keymap = {
    ...guess(3),
    layers: read.layers.map(({ bindings, name }, id) => ({
      id,
      name,
      bindings: bindings.map((it) => it ?? { ...empty, behaviorId: 9999 }),
    })),
  };
  const around = aroundConfig(
    source,
    "",
    keymap,
    catalog,
    { text: "", built: "" },
    3,
  );
  const later = new Map<number, Map<number, string>>();
  for (const { key, layerId, text } of around.absent ?? []) {
    later.set(layerId, (later.get(layerId) ?? new Map()).set(key, text));
  }
  change(keymap);
  const { text } = writeKeymapFile(
    keymap,
    catalog,
    [[0, 1, 2]],
    "Test",
    undefined,
    {
      head: around.head,
      later,
      inside: new Map(
        around.inside.map((entry) => [entry.layerId, entry.text]),
      ),
      spare: 0,
      isWhole: true,
    },
  );
  return patchKeymap({
    source,
    written: {
      keymap: { name: "", text, spots: [] },
      conf: { name: "", text: "", spots: [] },
      guessed: [],
      includes: [],
    } as unknown as Files,
    keymap,
    catalog,
    keyCount: 3,
    later: [],
    room: undefined,
  });
}

/** The next key keeps its column when there is room, so blanks may differ. */
const squeezed = (text: string | undefined) => text?.replace(/[ \t]+/g, " ");

describe.each(Object.entries(STYLES))("a keymap, %s", (_, source) => {
  it("stays as it is when nothing changed", () => {
    expect(change(source, () => undefined)).toBe(source);
  });

  it("changes only the key that changed", () => {
    const text = change(source, ({ layers }) => {
      layers[0].bindings[0] = SPACE;
    });
    expect(squeezed(text)).toBe(squeezed(source.replace("&kp A", "&kp SPACE")));
    const rows = diffLines(source, text!).filter(({ kind }) => kind !== "same");
    expect(rows, "one line out, one line in").toHaveLength(2);
  });

  it("changes a key on another layer", () => {
    const text = change(source, ({ layers }) => {
      layers[1].bindings[1] = SPACE;
    });
    expect(squeezed(text)).toBe(
      squeezed(source.replace("&trans", "&kp SPACE")),
    );
  });
});

it("a whole config keeps every line but one", () => {
  const source = readFileSync(
    "e2e/fixtures/zmk-config/config/corne.keymap",
    "utf8",
  );
  expect(source).toContain("do not lose them");
  const rows = diffLines(source, source.replace("&kp TAB", "&kp SPACE"));
  expect(rows.filter(({ kind }) => kind !== "same")).toHaveLength(2);
});

describe("the .conf", () => {
  it("gets what is missing, below, once", () => {
    const own = "# mine\nCONFIG_ZMK_SLEEP=y\n";
    const once = patchConf(own, ["CONFIG_ZMK_POINTING=y"]);
    expect(once).toBe("# mine\nCONFIG_ZMK_SLEEP=y\nCONFIG_ZMK_POINTING=y\n");
    expect(patchConf(once, ["CONFIG_ZMK_POINTING=y"])).toBe(once);
  });
});
