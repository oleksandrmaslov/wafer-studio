// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/** What the person can do about it, right below the sentence. */
export type NextStep = "sign-in" | "usage";

/** Something that went wrong, in words for the person. */
export class ProviderError extends Error {
  next?: NextStep;

  constructor(message: string, next?: NextStep) {
    super(message);
    this.next = next;
  }
}
