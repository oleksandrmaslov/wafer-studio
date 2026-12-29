// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * As much of protobuf as a message with a few numbers and texts needs. The
 * official client only knows the official messages, so what comes next to them is
 * read and written here.
 */

export type Field = readonly [number, number | string | Uint8Array];

const text = new TextEncoder();
const words = new TextDecoder();

function varint(value: number): number[] {
  const bytes: number[] = [];
  let rest = value;
  while (rest > 0x7f) {
    bytes.push(rest % 0x80 | 0x80);
    rest = Math.floor(rest / 0x80);
  }
  return [...bytes, rest];
}

export function pack(fields: readonly Field[]): Uint8Array {
  const bytes: number[] = [];
  for (const [number, value] of fields) {
    if (typeof value === "number") {
      bytes.push(...varint(number * 8), ...varint(value));
    } else {
      const inner = typeof value === "string" ? text.encode(value) : value;
      bytes.push(...varint(number * 8 + 2), ...varint(inner.length), ...inner);
    }
  }
  return new Uint8Array(bytes);
}

/** A message that has been taken apart. What it does not have is empty. */
export class Message {
  private readonly fields = new Map<number, (number | Uint8Array)[]>();

  constructor(bytes: Uint8Array) {
    let at = 0;
    const next = () => {
      let value = 0;
      for (let place = 1; ; place *= 0x80) {
        if (at >= bytes.length) throw new Error("This message ends too early.");
        const byte = bytes[at];
        at += 1;
        value += (byte & 0x7f) * place;
        if (byte < 0x80) return value;
      }
    };
    while (at < bytes.length) {
      const tag = next();
      const number = Math.floor(tag / 8);
      const kind = tag % 8;
      let value: number | Uint8Array;
      if (kind === 0) value = next();
      else {
        const size = kind === 2 ? next() : kind === 1 ? 8 : 4;
        if (at + size > bytes.length) {
          throw new Error("This message ends too early.");
        }
        value = bytes.slice(at, at + size);
        at += size;
      }
      this.fields.set(number, [...(this.fields.get(number) ?? []), value]);
    }
  }

  has(number: number): boolean {
    return this.fields.has(number);
  }

  number(number: number): number {
    const value = this.fields.get(number)?.at(-1);
    return typeof value === "number" ? value : 0;
  }

  bytes(number: number): Uint8Array | undefined {
    const value = this.fields.get(number)?.at(-1);
    return value instanceof Uint8Array ? value : undefined;
  }

  text(number: number): string {
    const bytes = this.bytes(number);
    // A name of a fixed length is filled up with zeros.
    return bytes ? words.decode(bytes).replace(/\0+$/, "") : "";
  }

  message(number: number): Message | undefined {
    const bytes = this.bytes(number);
    return bytes && new Message(bytes);
  }

  messages(number: number): Message[] {
    return (this.fields.get(number) ?? []).flatMap((value) =>
      value instanceof Uint8Array ? [new Message(value)] : [],
    );
  }
}
