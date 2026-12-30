// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

export const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;
