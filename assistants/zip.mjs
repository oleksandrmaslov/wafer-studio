// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/* Files as one ZIP file. The same files always give the same bytes. */
import { deflateRawSync } from "node:zlib";

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++)
    n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n >>> 0;
});

function crc32(bytes) {
  let crc = ~0;
  for (const byte of bytes) crc = (crc >>> 8) ^ TABLE[(crc ^ byte) & 0xff];
  return ~crc >>> 0;
}

/** 1 January 2026, so that a build does not depend on when it runs. */
const DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

/** `files`: { name, bytes }, where the name has / between folders. */
export function zip(files) {
  const parts = [];
  const list = [];
  let at = 0;

  for (const { name: text, bytes: plain } of files) {
    const name = Buffer.from(text);
    const packed = deflateRawSync(plain, { level: 9 });
    // What both headers say: version, UTF-8 names, deflate, time, date, sizes.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(0x0800, 2);
    shared.writeUInt16LE(8, 4);
    shared.writeUInt16LE(DATE, 8);
    shared.writeUInt32LE(crc32(plain), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(plain.length, 18);
    shared.writeUInt16LE(name.length, 22);

    const local = Buffer.concat([
      Buffer.from("PK\x03\x04", "latin1"),
      shared,
      name,
      packed,
    ]);
    const entry = Buffer.alloc(46);
    entry.write("PK\x01\x02", 0, "latin1");
    // Made on Unix, so that the rights below count: a plain file, 0644.
    entry.writeUInt16LE(0x0314, 4);
    shared.copy(entry, 6);
    entry.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    entry.writeUInt32LE(at, 42);
    parts.push(local);
    list.push(entry, name);
    at += local.length;
  }

  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}
