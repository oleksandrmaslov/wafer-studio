#!/usr/bin/env python3
# Copyright 2026 Oleksandr Maslov
# SPDX-License-Identifier: MIT
"""Packs what a keyboard is made of, so that its firmware can carry it.

The .keymap and the .conf go in as they are. Of the devicetree only the nodes of
ZMK do, because the rest is about the chip.
"""

import argparse
import gzip
import re
import zlib
from pathlib import Path

NODE = re.compile(r"^\t*(?:[\w,.+-]+: )*([\w,.+@/-]+) \{")


def without_comments(text: str) -> str:
    return re.sub(r"[ \t]*/\*.*?\*/", "", text, flags=re.S)


def nodes_of_zmk(dts: str) -> str:
    """The devicetree with only those nodes that ZMK reads, and their parents."""
    lines = [line.rstrip() for line in without_comments(dts).splitlines()]

    def block(start: int) -> tuple[list[str], int, bool]:
        """One node: its lines, the line after it, and if it is worth keeping."""
        own, children, index, is_wanted = [], [], start + 1, False
        while not lines[index].strip().startswith("};"):
            line = lines[index]
            if NODE.match(line):
                child, index, keep = block(index)
                if keep:
                    children += child
                continue
            # A phandle is only the number behind a label.
            if line.strip() and not line.strip().startswith("phandle ="):
                own.append(line)
                if re.search(r'compatible = .*"(zmk|wafer),|#(sensor-)?binding-cells', line):
                    is_wanted = True
            index += 1
        name = NODE.match(lines[start])
        if name and name[1] == "chosen":
            own = [line for line in own if "zmk," in line]
            is_wanted = bool(own)
        # Layers, combos and the like have no compatible of their own.
        inside = re.search(
            r'"zmk,(keymap|combos|conditional-layers|underglow-indicators)"', "\n".join(own)
        )
        if inside:
            children = every_child(start)
        if not is_wanted and not children:
            return [], index + 1, False
        kept = own if is_wanted else []
        return [lines[start], *kept, *children, lines[index]], index + 1, True

    def every_child(start: int) -> list[str]:
        found, depth, index = [], 0, start + 1
        while True:
            line = lines[index]
            if depth == 0 and line.strip().startswith("};"):
                return found
            if NODE.match(line):
                depth += 1
            if depth > 0 and line.strip() and not line.strip().startswith("phandle ="):
                found.append(line)
            if line.strip().startswith("};"):
                depth -= 1
            index += 1

    root = next(index for index, line in enumerate(lines) if line == "/ {")
    kept, _, _ = block(root)
    return "/dts-v1/;\n" + "\n".join(kept) + "\n"


def as_c(name: str, data: bytes) -> str:
    rows = [data[at : at + 16] for at in range(0, len(data), 16)]
    body = ",\n".join("    " + ", ".join(f"0x{byte:02x}" for byte in row) for row in rows)
    return f"static const uint8_t {name}[] = {{\n{body}}};\n"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--keymap", type=Path)
    parser.add_argument("--tree", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    documents: list[tuple[str, str, str]] = []
    if args.keymap:
        documents.append(("KEYMAP", args.keymap.name, args.keymap.read_text("utf-8")))
        conf = args.keymap.with_suffix(".conf")
        if conf.exists() and conf.read_text("utf-8").strip():
            documents.append(("CONF", conf.name, conf.read_text("utf-8")))
    if args.tree:
        documents.append(("TREE", "zmk.dts", nodes_of_zmk(args.tree.read_text("utf-8"))))

    code, entries = [], []
    for kind, name, text in documents:
        # The same text gives the same bytes on every computer.
        data = gzip.compress(text.encode(), 9, mtime=0)
        code.append(as_c(f"wafer_document_{kind.lower()}", data))
        entries.append(
            f"    {{.kind = wafer_dts_Kind_{kind}, .packing = wafer_dts_Packing_GZIP, "
            f'.name = "{name[:47]}", .data = wafer_document_{kind.lower()}, '
            f".size = {len(data)}, .crc32 = {zlib.crc32(data)}U}},"
        )
        print(f"-- zmk-wafer-protocol: {name}, {len(text)} bytes, {len(data)} in the firmware")
    entries_text = " \\\n".join(entries)
    args.out.write_text(
        "/* Written by scripts/pack.py. */\n"
        + "\n".join(code)
        + f"\n#define WAFER_DOCUMENTS \\\n{entries_text}\n"
    )


if __name__ == "__main__":
    main()
