// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * Looks at the layouts that people added with the form: is the keymap there, and does it
 * say what the file here says about it? Runs for every pull request.
 */
import { mkdtempSync } from "node:fs";
import { readdir, readFile as readText } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { keyOf, type Layout } from "../../src/layouts/entry";
import { isEntry } from "../../src/layouts/read/entry";
import { Disk } from "./disk";
import { readFile } from "./read";

const HERE = new URL("../../src/layouts/", import.meta.url);
const disk = new Disk(mkdtempSync(join(tmpdir(), "layouts-")));
const { layouts } = JSON.parse(
  await readText(new URL("found.json", HERE), "utf8"),
) as { layouts: Layout[] };
const known = new Set(layouts.map(keyOf));
const problems: string[] = [];

for (const name of await readdir(new URL("added/", HERE))) {
  if (name === "README.md") continue;
  const say = (problem: string) => problems.push(`${name}: ${problem}`);
  const entry: unknown = JSON.parse(
    await readText(new URL(`added/${name}`, HERE), "utf8"),
  );
  if (!isEntry(entry)) {
    say("This is not what the form in Studio writes.");
    continue;
  }
  if (known.has(keyOf(entry))) {
    say("This layout is in the gallery already.");
    continue;
  }
  try {
    const clone = await disk.open(entry.repo);
    const { layout } = await readFile(clone, entry.file, entry);
    for (const key of ["keys", "letters", "combos", "has", "layers"] as const) {
      // The author may have gone on since. Then the crawler will take the new one.
      if (
        clone.at === entry.at &&
        !isDeepStrictEqual(layout[key], entry[key])
      ) {
        say(`"${key}" should be ${JSON.stringify(layout[key])}`);
      }
    }
  } catch (error) {
    say(error instanceof Error ? error.message : String(error));
  }
}
for (const problem of problems) {
  console.log(
    process.env.GITHUB_ACTIONS ? `::error::${problem}` : `- ${problem}`,
  );
}
if (problems.length > 0) process.exit(1);
console.log("All layouts that people added are what they say.");
