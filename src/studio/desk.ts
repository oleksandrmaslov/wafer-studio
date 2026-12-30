// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import type { OwnCode } from "./code/own";
import type {
  BehaviorBinding,
  Keymap,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import type { BoardShape } from "./geometry";
import type { Place } from "./model/reach";
import type { KeyView } from "./model/view";

/** What the big stage shows: the keys, what they print, or a sheet of paper. */
export type Room = "edit" | "test" | "print";

/** Waiting for a key on the real keyboard: one, or one after the other. */
export type Listening = "one" | "all" | undefined;

/** What the panel is about when no key is chosen. */
export type LayerRoom = "layer" | "firmware" | "changes";

export type LayerChanges = ReadonlyMap<
  number,
  ReadonlyMap<number, BehaviorBinding>
>;

/** What something would do to the keyboard, shown before it is done. */
export interface Preview {
  label: string;
  changes: LayerChanges;
  /** Layers that are not there yet. Their keys are filed under NOT_YET and up. */
  newLayers?: readonly string[];
  /** Which of them is open. Without it one that is there is open. */
  openNew?: number;
  /** The keys on the first layer that would open it. */
  via?: readonly number[];
  /** With the layers that would come with it, for their names. */
  layers?: Keymap["layers"];
  /** With the code that would come with it. */
  own?: OwnCode;
  /** What a chatbot proposed. People walk through its layers and compare. */
  proposal?: string;
  /** The board shows how it was. */
  isBefore?: boolean;
  /** One key that somebody points at in the list. */
  look?: number;
}

export interface Change {
  layerId: number;
  position: number;
  before: BehaviorBinding | undefined;
  after: BehaviorBinding;
}

export interface Command {
  id: string;
  label: string;
  words?: string;
  keys?: string;
  disabled?: boolean;
  run: () => void;
}

export type Found =
  | { kind: "place"; place: Place; how: string }
  | { kind: "put"; char: string }
  | { kind: "command"; command: Command };

/** A layer the way it is printed. */
export interface SheetLayer {
  name: string;
  reach: string;
  keys: { view: KeyView; below?: KeyView }[];
}

export interface BoardKey {
  view: KeyView;
  /** What it does after the next build, when that is something else. */
  later?: string;
  /** What shows through a see-through key. */
  below?: KeyView;
}

export interface BoardProps {
  shape: BoardShape;
  keys: BoardKey[];
  label: string;
  selected?: ReadonlySet<number>;
  changed?: ReadonlySet<number>;
  drying?: ReadonlySet<number>;
  live?: ReadonlySet<number>;
  heard?: ReadonlySet<number>;
  lit?: ReadonlySet<number>;
  /** Keys that have to be held to get to the lit one. */
  via?: ReadonlySet<number>;
  searching?: boolean;
  placing?: boolean;
  /** What is changed is only a proposal. */
  isPreview?: boolean;
  /** The preview shows how it was. */
  isBefore?: boolean;
  /** Somebody is typing. Changes show at once, without any movement. */
  still?: boolean;
  tabStop?: number;
  onPick?: (position: number, event: { shift: boolean; add: boolean }) => void;
  onArea?: (positions: number[]) => void;
  onSwap?: (from: number, to: number) => void;
  onEmpty?: () => void;
  onHover?: (position: number | undefined) => void;
}
