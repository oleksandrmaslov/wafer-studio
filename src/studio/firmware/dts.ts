// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

// Not the call that writes everything to the console: most keyboards answer "not
// found" here, which is no error, and the others answer in many small pieces.
import {
  call_rpc,
  type RpcConnection,
} from "@zmkfirmware/zmk-studio-ts-client";
import type { Custom } from "../../rpc/connection";
import { Message, pack } from "../../rpc/wire";

/*
 * The keyboard tells what it is made of: its .keymap, its .conf and the
 * devicetree that came out of them. The messages are in
 * protocol/firmware/proto/wafer/dts.proto, and protocol/README.md explains them.
 */

const NAME = "wafer__dts";
const VERSION = 1;

export type Kind = "keymap" | "conf" | "tree";
const KINDS: readonly Kind[] = ["keymap", "conf", "tree"];

export interface Carried {
  kind: Kind;
  name: string;
  text: string;
  /** The same number, the same text. */
  crc32: number;
}

/** Which layers are on, as ids. */
export interface LiveLayers {
  on: number[];
  top: number;
}

export interface DtsLink {
  index: number;
  canWatch: boolean;
  documents: { kind: Kind; name: string; size: number; crc32: number }[];
  read: (document: number) => Promise<Carried>;
  watch: (isOn: boolean) => Promise<LiveLayers | undefined>;
  /** What a notification says, if it is one of these. */
  layersIn: (custom: Uint8Array) => LiveLayers | undefined;
}

const layersOf = (message: Message): LiveLayers => ({
  on: Array.from({ length: 32 }, (_, id) => id).filter(
    (id) => Math.floor(message.number(1) / 2 ** id) % 2 === 1,
  ),
  top: message.number(2),
});

async function unzip(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

/** undefined when this firmware does not know what we talk about. */
async function askCustom(
  conn: RpcConnection,
  custom: Uint8Array,
): Promise<Message | undefined> {
  try {
    const request = { custom } as Parameters<typeof call_rpc>[1];
    const { custom: answer } = (await call_rpc(conn, request)) as Custom;
    return answer && new Message(answer);
  } catch {
    // ZMK says "not found", and forgets the number of the question while doing
    // so. The client then complains about the number. Both mean no.
    return undefined;
  }
}

export async function findDts(
  conn: RpcConnection,
): Promise<DtsLink | undefined> {
  const list = await askCustom(conn, pack([[1, new Uint8Array()]]));
  const index = list
    ?.message(1)
    ?.messages(1)
    .find((entry) => entry.text(2) === NAME)
    ?.number(1);
  if (index === undefined) return undefined;

  const call = async (request: Uint8Array): Promise<Message> => {
    const inner = pack([
      [1, index],
      [2, request],
    ]);
    const answer = await askCustom(conn, pack([[2, inner]]));
    const payload = answer?.message(2)?.message(2);
    if (!payload || payload.has(1)) {
      throw new Error("The keyboard does not tell what it is made of.");
    }
    return payload;
  };

  const about = (await call(pack([[1, pack([[1, VERSION]])]]))).message(2);
  if (!about) return undefined;
  const documents = about.messages(2).map((entry) => ({
    kind: KINDS[entry.number(1)],
    name: entry.text(2),
    isPacked: entry.number(3) === 1,
    size: entry.number(4),
    crc32: entry.number(5),
  }));

  return {
    index,
    canWatch: about.number(4) === 1,
    documents,
    read: async (document) => {
      const { crc32, isPacked, kind, name, size } = documents[document];
      const bytes = new Uint8Array(size);
      for (let from = 0; from < size; ) {
        const request = pack([
          [1, document],
          [2, from],
        ]);
        const piece = (await call(pack([[2, request]]))).message(3)?.bytes(3);
        if (!piece?.length) throw new Error(`${name} did not arrive.`);
        bytes.set(piece.subarray(0, size - from), from);
        from += piece.length;
      }
      const text = isPacked
        ? await unzip(bytes)
        : new TextDecoder().decode(bytes);
      return { crc32, kind, name, text };
    },
    watch: async (isOn) => {
      const layers = (
        await call(pack([[3, pack([[1, isOn ? 1 : 0]])]]))
      ).message(4);
      return layers && layersOf(layers);
    },
    layersIn: (custom) => {
      const notice = new Message(custom).message(1);
      if (notice?.number(1) !== index) return undefined;
      const layers = notice.message(2)?.message(1);
      return layers && layersOf(layers);
    },
  };
}
