// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "vitest/config";

/* What needs no browser: files, checks, colours. The rest is in e2e/. */
export default defineConfig({
  test: { include: ["src/**/*.test.ts"] },
});
