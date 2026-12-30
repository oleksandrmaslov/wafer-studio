// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { parsePlace } from "./api";
import { keyPage } from "./signIn";

describe("a link to a repository", () => {
  const place = { owner: "alex", name: "zmk-config" };
  it.each([
    "alex/zmk-config",
    "github.com/alex/zmk-config",
    "https://github.com/alex/zmk-config",
    "https://www.github.com/alex/zmk-config.git",
    "https://github.com/alex/zmk-config/?tab=readme-ov-file#keys",
  ])("%s", (link) => expect(parsePlace(link)).toMatchObject(place));

  it("may name a branch", () => {
    expect(
      parsePlace("https://github.com/alex/zmk-config/tree/split%2Fnew"),
    ).toEqual({ ...place, branch: "split/new" });
  });

  it.each([
    "",
    "nonsense",
    "https://example.com/alex/zmk-config",
    "https://github.com/alex",
    "alex/..",
    "https://github.com.evil.example/alex/zmk-config",
  ])("not %j", (link) => expect(parsePlace(link)).toBeUndefined());
});

it("the page for a key asks for as little as possible", () => {
  const { origin, searchParams } = new URL(
    keyPage({ owner: "alex", name: "zmk-config" }),
  );
  expect(origin).toBe("https://github.com");
  const rights = Object.fromEntries(searchParams);
  expect(rights).toMatchObject({ contents: "write", actions: "read" });
  expect(Object.values(rights).filter((it) => it === "write")).toHaveLength(1);
});
