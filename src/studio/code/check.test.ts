// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { checkConf, checkNames, checkShape } from "./check";

const GOOD = `#include <behaviors.dtsi>
#include <dt-bindings/zmk/keys.h>

/ {
    macros {
        hi: hi {
            compatible = "zmk,behavior-macro";
            #binding-cells = <0>;
            bindings = <&kp H &kp I>; // both
        };
    };
    combos {
        compatible = "zmk,combos";
        esc { timeout-ms = <40>; key-positions = <1 2>; bindings = <&kp ESC>; };
    };
};
`;
const around = {
  known: new Set(["kp", "mo", "trans"]),
  keyCount: 42,
  layerCount: 3,
} as unknown as Parameters<typeof checkNames>[1];

describe("what would break the build", () => {
  it("finds nothing where nothing is wrong", () => {
    expect(checkShape(GOOD)).toEqual([]);
    expect(checkNames(GOOD, around)).toEqual([]);
  });

  it.each([
    ["a semicolon", GOOD.replace("<0>;", "<0>"), "line 8"],
    ["a bracket", GOOD.replace("hi: hi {", "hi: hi {{"), "{"],
    ["the end of a list", GOOD.replace("&kp I>", "&kp I"), "<"],
  ])("names %s, with the line", (_, source, says) => {
    const problems = checkShape(source);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join(" ").toLowerCase()).toContain(says);
  });

  it.each([
    ["a key that ZMK does not have", "&kp ESC", "&kp ESCC", "ESCC"],
    ["a behavior nobody defined", "&kp ESC", "&capz", "capz"],
    ["too many values", "&kp ESC", "&kp ESC 1", "takes 1"],
    ["a key the board does not have", "<1 2>", "<1 99>", "99"],
  ])("names %s", (_, from, to, says) => {
    const problems = checkNames(GOOD.replace(from, to), around);
    expect(problems.join(" ")).toContain(says);
  });

  it("reads a .conf", () => {
    expect(checkConf("# note\nCONFIG_ZMK_SLEEP=y\n")).toEqual([]);
    expect(checkConf("ZMK_SLEEP y\n")).toHaveLength(1);
  });
});
