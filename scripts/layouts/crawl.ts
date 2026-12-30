// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * Looks for layouts on GitHub and writes what the gallery shows.
 *
 *   npm run layouts                 everything, half an hour
 *   npm run layouts -- --cache DIR  what was fetched before is used again
 *
 * It needs `gh`, signed in or with GH_TOKEN, for the search. Repositories are fetched
 * with git, and only read: nothing in them is run. .github/workflows/layouts.yml does it
 * every week and opens a pull request with what is new.
 */
import { existsSync, mkdtempSync } from "node:fs";
import { readdir, readFile as readText, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  byOf,
  keyOf,
  nameOf,
  type Content,
  type Layout,
} from "../../src/layouts/entry";
import { keymapsIn } from "../../src/layouts/read/keymaps";
import { isLicenceFile, readLicence } from "../../src/layouts/read/licence";
import { Disk } from "./disk";
import { search, type Repo } from "./github";
import {
  addPictures,
  readBest,
  readFile,
  withoutCopies,
  type Pictures,
  type Read,
} from "./read";

const HERE = new URL("../../src/layouts/", import.meta.url);
const inside = (name: string) => new URL(name, HERE);

/** GitHub shows a thousand for each search, so the stars cut them into pieces. */
const SEARCHES = [
  "zmk-config in:name stars:>=3 fork:true",
  "zmk-config in:name stars:2 fork:true",
  "zmk-config in:name stars:1 fork:true",
  "zmk in:name stars:>=2 fork:true",
  "zmk in:name stars:1 fork:true",
  "zmk in:description,readme keymap in:name,description,readme stars:>=1",
  "zmk keyboard in:name,description,readme stars:>=1",
  "topic:zmk-config fork:true",
  "topic:zmk stars:>=1 fork:true",
  "topic:zmk-firmware stars:>=1 fork:true",
  "miryoku zmk in:name,description,readme stars:>=1 fork:true",
];
/** ZMK, its helpers and what is made to begin with. Not how somebody types. */
const NOT_A_PERSON =
  /^zmkfirmware\/|\/(zmk|zmk-fork|zmk-studio|zmk-helpers|zmk-docs)$|template/i;
const MOST_KB = 400_000;
const AT_ONCE = 12;

/** Layouts that have to be there by themselves: with a name, or in several versions. */
interface Asked {
  repo: string;
  file: string;
  title?: string;
  defines?: string[];
}

async function each<T>(all: readonly T[], work: (one: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (next < all.length) {
        const one = all[next];
        next += 1;
        await work(one);
      }
    }),
  );
}

const readJson = async <T>(name: string): Promise<T> =>
  JSON.parse(await readText(inside(name), "utf8")) as T;

const { values } = parseArgs({
  options: { cache: { type: "string" }, limit: { type: "string" } },
});
const disk = new Disk(values.cache ?? mkdtempSync(join(tmpdir(), "layouts-")));
const asked = await readJson<Asked[]>("asked.json");
const before = await readJson<{ layouts: Layout[] }>("found.json").catch(
  () => ({ layouts: [] }),
);
const out = new Set(
  (await readText(inside("out.txt"), "utf8"))
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => line.trim().toLowerCase()),
);

// What people added with the form is asked for from now on, under the name they gave it.
const added = (await readdir(inside("added/")))
  .filter((name) => name.endsWith(".json"))
  .map((name) => `added/${name}`);
for (const name of added) {
  const { file, repo, title } = await readJson<Layout>(name);
  if (asked.some((one) => keyOf(one) === keyOf({ repo, file }))) continue;
  asked.push(title ? { repo, file, title } : { repo, file });
}

// ---- What there is ------------------------------------------------------------------

/** With a cache also what GitHub found. The search takes longer than the rest. */
const heard = values.cache && join(values.cache, "repos.json");
const repos: Map<string, Repo> =
  heard && existsSync(heard)
    ? new Map(JSON.parse(await readText(heard, "utf8")) as [string, Repo][])
    : await search(SEARCHES);
const wanted = new Set(
  [...asked, ...before.layouts].map(({ repo }) => repo.toLowerCase()),
);
const missing = [...wanted].filter((repo) => !repos.has(repo));
for (let at = 0; at < missing.length; at += 5) {
  const some = missing.slice(at, at + 5).map((repo) => `repo:${repo}`);
  for (const [repo, one] of await search([`${some.join(" ")} fork:true`])) {
    repos.set(repo, one);
  }
}
if (heard) await writeFile(heard, JSON.stringify([...repos]));
const list: Repo[] = [...repos.values()]
  .filter(
    ({ repo, size }) =>
      !out.has(repo.toLowerCase()) &&
      (wanted.has(repo.toLowerCase()) ||
        (!NOT_A_PERSON.test(repo) && size < MOST_KB)),
  )
  .sort(
    (left, right) =>
      right.stars - left.stars ||
      Number(left.isFork) - Number(right.isFork) ||
      left.repo.localeCompare(right.repo),
  )
  .slice(0, values.limit ? Number(values.limit) : undefined);
console.log(`${list.length} repositories to read`);

// ---- Reading ---------------------------------------------------------------------------

const why = new Map<string, number>();
const say = (reason: string) => {
  const plain = reason.split("\n")[0].replace(/\d+/g, "n").slice(0, 90);
  why.set(plain, (why.get(plain) ?? 0) + 1);
};

/** What ZMK's own keyboards come with. Who has only that has no layout yet. */
const stock: Read[] = [];
const zmk = await disk.open("zmkfirmware/zmk", "main");
for (const file of [...zmk.names].filter((name) =>
  /^app\/boards\/.*\.keymap$/.test(name),
)) {
  await readFile(zmk, file, { stars: 0 }).then(
    (read) => stock.push(read),
    () => undefined,
  );
}

const pictures: Pictures = new Map();
const withKeymaps: Repo[] = [];
await each(list, async (one) => {
  try {
    const clone = await disk.open(one.repo);
    if (keymapsIn(clone.names).length > 0) withKeymaps.push(one);
    await addPictures(clone, pictures);
    clone.forget();
  } catch (error) {
    say(`git: ${error instanceof Error ? error.message : error}`);
  }
});
for (const known of pictures.values()) known.sort();
console.log(
  `${withKeymaps.length} with keymaps, pictures of ${pictures.size} keyboards`,
);

const reads: Read[] = [];
await each(withKeymaps, async ({ repo, stars }) => {
  const own = asked.filter(
    (one) => one.repo.toLowerCase() === repo.toLowerCase(),
  );
  try {
    if (own.length === 0) {
      const read = await readBest(disk, repo, stars, pictures, (_, reason) =>
        say(reason),
      );
      if (read) reads.push(read);
      (await disk.open(repo)).forget();
      return;
    }
    const clone = await disk.open(repo);
    for (const { defines, file, title } of own) {
      reads.push(
        await readFile(clone, file, { stars, title, defines }, pictures),
      );
    }
  } catch (error) {
    say(`${error instanceof Error ? error.message : error}`);
  }
});

/** Where it stands in the list of those. */
const askedAt = (layout: Layout) =>
  asked.findIndex((one) => keyOf(one) === keyOf(layout));
const isAsked = (layout: Layout) => askedAt(layout) >= 0;
const place = new Map(list.map(({ repo }, at) => [repo, at]));
reads.sort(
  (left, right) =>
    // What was asked for is never the copy of something else.
    Number(isAsked(right.layout)) - Number(isAsked(left.layout)) ||
    (place.get(left.layout.repo) ?? 0) - (place.get(right.layout.repo) ?? 0) ||
    keyOf(left.layout).localeCompare(keyOf(right.layout)),
);
/** People have links to the ones that were there. */
const there = new Set(before.layouts.filter(({ at }) => at).map(keyOf));
const { copies, kept } = withoutCopies(
  reads,
  stock,
  (layout) => isAsked(layout) || there.has(keyOf(layout)),
);

// ---- Writing ----------------------------------------------------------------------------

/** Everything that it is made of may be copied, also from other repositories. */
async function isFree({ licence, parts }: Layout): Promise<boolean> {
  if (!licence) return false;
  for (const part of parts) {
    const far = /^\/\/([^/]+\/[^/]+)\/([^/]+)\//.exec(part);
    if (!far) continue;
    const clone = await disk.open(far[1], decodeURIComponent(far[2]));
    const file = [...clone.names].find(isLicenceFile);
    if (!readLicence(file && (await clone.text(file)), "")) return false;
  }
  return true;
}

const layouts: Layout[] = [];
const contents: Record<string, Content> = {};
for (const { content, layout } of kept) {
  const isKept = await isFree(layout);
  if (!isKept) {
    delete layout.licence;
    delete layout.whose;
  } else {
    // Nothing has to be fetched for it. The picture helps others with this keyboard.
    layout.parts = content.drawn ? layout.parts.slice(-1) : [];
    contents[keyOf(layout)] = content;
  }
  layouts.push(layout);
}
layouts.sort(
  (left, right) =>
    right.stars - left.stars ||
    nameOf(left).toLowerCase().localeCompare(nameOf(right).toLowerCase()) ||
    askedAt(left) - askedAt(right) ||
    keyOf(left).localeCompare(keyOf(right)),
);

const about = "Written by scripts/layouts/crawl.ts, do not edit.";
const lines = (all: string[]) => `\n${all.join(",\n")}\n`;
await writeFile(
  inside("found.json"),
  `{"about":${JSON.stringify(about)},"layouts":[${lines(
    layouts.map((layout) => JSON.stringify(layout)),
  )}]}\n`,
);
await writeFile(
  inside("kept.json"),
  `{"about":${JSON.stringify(
    `Layouts by the people named in found.json, each under its own licence. ${about}`,
  )},"contents":{${lines(
    layouts.flatMap((layout) => {
      const content = contents[keyOf(layout)];
      return content
        ? [`${JSON.stringify(keyOf(layout))}:${JSON.stringify(content)}`]
        : [];
    }),
  )}}}\n`,
);
if (added.length > 0) {
  await writeFile(inside("asked.json"), `${JSON.stringify(asked, null, 2)}\n`);
  await Promise.all(added.map((name) => rm(inside(name))));
}

const old = new Set(before.layouts.map(keyOf));
const now = new Set(layouts.map(keyOf));
const fresh = layouts.filter((layout) => !old.has(keyOf(layout)));
const gone = before.layouts.filter((layout) => !now.has(keyOf(layout)));
const count = Object.keys(contents).length;
const report = [
  `${layouts.length} layouts by ${new Set(layouts.map(byOf)).size} people. ` +
    `${count} have a licence and are kept in the repository, the others are read ` +
    `from GitHub when somebody opens them.`,
  "",
  `New: ${fresh.length}. Gone: ${gone.length}.`,
  ...fresh
    .slice(0, 60)
    .map(
      ({ keys, letters, repo, stars }) =>
        `- [${repo}](https://github.com/${repo}), ${keys} keys, ${letters || "own letters"}, ${stars} stars`,
    ),
  ...(fresh.length > 60 ? [`- and ${fresh.length - 60} more`] : []),
  ...(gone.length > 0 ? ["", "Gone:"] : []),
  ...gone.slice(0, 40).map(({ repo }) => `- ${repo}`),
  "",
  `${copies} were copies of others, or what a keyboard comes with.`,
].join("\n");
await writeFile(new URL("../../layouts-report.md", HERE), `${report}\n`);
console.log(report);
console.log(
  [...why]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 14)
    .map(([reason, times]) => `${times}  ${reason}`)
    .join("\n"),
);
