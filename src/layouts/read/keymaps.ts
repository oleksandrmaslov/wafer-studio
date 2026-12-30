// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/** Not somebody's keymap: what a program is tried with, and ZMK itself. */
const NOT_THEIRS =
  /(^|\/)(tests?|fixtures?|snapshots?|examples?|demo|templates?|node_modules|zephyr|app\/(boards|tests)|archived?|old|backups?)\//i;

/** The keymaps in a repository. */
export const keymapsIn = (names: Iterable<string>): string[] =>
  [...names]
    .filter((path) => path.endsWith(".keymap") && !NOT_THEIRS.test(path))
    .sort();
