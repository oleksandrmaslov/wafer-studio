// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Page } from "@playwright/test";

const row = (keys: string) =>
  keys
    .split(" ")
    .map((key) => `&kp ${key}`)
    .join(" ");

/** A keymap for 34 keys. It stands in for every keymap on GitHub. */
export const KEYMAP = `
#include <behaviors.dtsi>
#include <dt-bindings/zmk/keys.h>
/ { keymap { compatible = "zmk,keymap";
  letters { display-name = "Letters"; bindings = <
    ${row("Q W F P B J L U Y SQT")}
    &mt LGUI A ${row("R S T G M N E I O")}
    ${row("Z X C D V K H COMMA DOT FSLH")}
    &mo 1 &kp SPACE &kp ENTER &kp TAB
  >; };
  numbers { display-name = "Numbers"; bindings = <
    ${row("N1 N2 N3 N4 N5 N6 N7 N8 N9 N0")}
    ${"&trans ".repeat(24)}
  >; };
}; };`;
/** The same in two files. */
const HOME = "#define HOME(key) &mt LGUI key\n";
const IN_TWO = `#include "home.dtsi"\n${KEYMAP.replace("&mt LGUI A", "HOME(A)")}`;

const ANSWER = { headers: { "access-control-allow-origin": "*" } };
const COMMIT = "1".repeat(40);

/** What the page reads from GitHub. Nothing of it leaves this machine. */
export async function standInForGitHub(page: Page) {
  await page.route("https://raw.githubusercontent.com/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const isOfAda = path.startsWith("/ada/");
    const body = path.endsWith(".keymap")
      ? isOfAda
        ? IN_TWO
        : KEYMAP
      : path.endsWith("/home.dtsi")
        ? HOME
        : "";
    return route.fulfill({ ...ANSWER, body, contentType: "text/plain" });
  });
}

/** A repository that nobody has seen yet, with a keymap that is none. */
export async function repository(page: Page, api: string, name: string) {
  const files = [
    "README.md",
    "config/cradio.keymap",
    "config/home.dtsi",
    "tests/old.keymap",
  ];
  await page.route(`${api}/repos/**`, (route) => {
    const path = new URL(route.request().url()).pathname.slice(
      "/repos/".length,
    );
    const answers: Record<string, unknown> = {
      [name]: { full_name: name, stargazers_count: 3 },
      [`${name}/git/trees/${COMMIT}`]: {
        tree: files.map((path) => ({ path, type: "blob", size: 100 })),
      },
    };
    if (path === `${name}/commits/HEAD`) {
      return route.fulfill({ ...ANSWER, body: COMMIT });
    }
    return answers[path]
      ? route.fulfill({ ...ANSWER, json: answers[path] })
      : route.fulfill({ ...ANSWER, status: 404, json: {} });
  });
}
