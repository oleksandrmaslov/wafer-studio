// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { Ink } from "../view/DrawnBoard";

/** On the page. The keys are black in the light and in the dark, as everywhere. */
export const PAGE: Ink = {
  key: "var(--key)",
  edge: "none",
  hole: "var(--through)",
  legend: "#fff",
  faint: "var(--label-2)",
  ash: "var(--key-sub)",
};
/** On the film a key without anything is a hole in it. */
export const FILM: Ink = {
  key: "#0b0b0d",
  edge: "none",
  hole: "rgb(11 11 13 / 0.72)",
  legend: "#fff",
  faint: "rgb(255 255 255 / 0.7)",
  ash: "#b0b0b9",
};
