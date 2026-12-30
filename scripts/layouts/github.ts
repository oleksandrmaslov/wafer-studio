// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

export interface Repo {
  repo: string;
  stars: number;
  isFork: boolean;
  /** In KB. */
  size: number;
}

interface Answer {
  total_count: number;
  items: {
    full_name: string;
    stargazers_count: number;
    fork: boolean;
    size: number;
  }[];
}

/** GitHub lets one search thirty times a minute. */
const PAUSE_MS = 2_100;
const PAGE = 100;
/** It never shows more than a thousand, whatever there is. */
const MOST_PAGES = 10;

async function ask(query: string, page: number): Promise<Answer> {
  for (let tries = 1; ; tries += 1) {
    await sleep(PAUSE_MS);
    try {
      const { stdout } = await run(
        "gh",
        [
          ...["api", "-X", "GET", "search/repositories"],
          ...["-f", `q=${query}`, "-f", "sort=stars"],
          ...["-f", `per_page=${PAGE}`, "-f", `page=${page}`],
        ],
        { maxBuffer: 64 * 1024 * 1024 },
      );
      return JSON.parse(stdout) as Answer;
    } catch (error) {
      if (tries === 4) throw error;
      await sleep(20_000 * tries);
    }
  }
}

/** Before the first repository about ZMK. */
const BEGIN = Date.UTC(2020, 0, 1);
const DAY_MS = 86_400_000;
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Every repository that one of these searches finds. */
export async function search(
  queries: readonly string[],
): Promise<Map<string, Repo>> {
  const found = new Map<string, Repo>();
  const add = ({ items }: Answer) => {
    for (const item of items) {
      found.set(item.full_name.toLowerCase(), {
        repo: item.full_name,
        stars: item.stargazers_count,
        isFork: item.fork,
        size: item.size,
      });
    }
    return items.length === PAGE;
  };
  /** Too many for one search are searched in two halves, by when they were made. */
  const between = async (query: string, from: number, to: number) => {
    const isAll = from === BEGIN && to >= Date.now();
    const whole = isAll
      ? query
      : `${query} created:${dayOf(from)}..${dayOf(to)}`;
    const first = await ask(whole, 1);
    if (first.total_count > PAGE * MOST_PAGES && to - from > 2 * DAY_MS) {
      const half = from + Math.floor((to - from) / DAY_MS / 2) * DAY_MS;
      await between(query, from, half);
      await between(query, half + DAY_MS, to);
      return;
    }
    console.log(`${first.total_count} for ${whole}`);
    let isMore = add(first);
    for (let page = 2; isMore && page <= MOST_PAGES; page += 1) {
      isMore = add(await ask(whole, page));
    }
  };
  for (const query of queries) {
    await between(query, BEGIN, Date.now() + DAY_MS);
  }
  return found;
}
