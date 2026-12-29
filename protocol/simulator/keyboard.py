#!/usr/bin/env python3
# Copyright 2026 Oleksandr Maslov
# SPDX-License-Identifier: MIT
"""Starts a simulated keyboard, presses its keys and talks to it like Studio.

On its own it hands the keyboard to another program, one JSON per line:

    python3 keyboard.py PROGRAM FLASH [--erase]

    it says    {"studio": "base64"}   what the keyboard sends to Studio
               {"log": "text"}        what the firmware says
    it takes   {"studio": "base64"}, {"press": [row, column]}, {"release": [row, column]}
"""

from __future__ import annotations

import base64
import json
import os
import re
import select
import subprocess
import sys
import threading
import time
import tty

SOF, ESC, EOF = 0xAB, 0xAC, 0xAD


class Keyboard:
    def __init__(self, program: str, flash: str, erase: bool = False):
        self.log: list[str] = []
        self.process = subprocess.Popen(
            [program, f"--flash={flash}", *(["--flash_erase"] if erase else [])],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        ports: dict[str, str] = {}
        while len(ports) < 2:
            line = self.process.stdout.readline()
            if not line:
                raise RuntimeError("It stopped: " + "".join(self.log))
            self.log.append(line)
            if found := re.match(r"(uart(?:_1)?) connected to pseudotty: (\S+)", line):
                ports[found[1]] = found[2]
        self.studio_port = ports["uart_1"]
        self._keys = self._open(ports["uart"])
        self._studio = self._open(ports["uart_1"])
        self._rest = b""
        threading.Thread(target=self._follow, daemon=True).start()
        time.sleep(0.3)

    @staticmethod
    def _open(path: str) -> int:
        port = os.open(path, os.O_RDWR | os.O_NOCTTY)
        tty.setraw(port)
        return port

    def _follow(self) -> None:
        self.log.extend(self.process.stdout)

    def press(self, row: int, column: int) -> None:
        os.write(self._keys, f"+{row} {column}\n".encode())
        time.sleep(0.05)

    def release(self, row: int, column: int) -> None:
        os.write(self._keys, f"-{row} {column}\n".encode())
        time.sleep(0.05)

    def tap(self, row: int, column: int) -> None:
        self.press(row, column)
        self.release(row, column)

    def send(self, message: bytes) -> None:
        out = bytearray([SOF])
        for byte in message:
            out += bytes([ESC, byte] if byte in (SOF, ESC, EOF) else [byte])
        os.write(self._studio, bytes([*out, EOF]))

    def receive(self, wait: float = 3) -> bytes | None:
        """The next message, or None when there is none in time."""
        message, state, end = bytearray(), "idle", time.time() + wait
        while time.time() < end:
            if not self._rest:
                if not select.select([self._studio], [], [], 0.05)[0]:
                    continue
                self._rest = os.read(self._studio, 4096)
            byte, self._rest = self._rest[0], self._rest[1:]
            if state == "idle":
                state = "data" if byte == SOF else "idle"
            elif state == "escaped":
                message.append(byte)
                state = "data"
            elif byte == ESC:
                state = "escaped"
            elif byte == EOF:
                return bytes(message)
            else:
                message.append(byte)
        return None

    def close(self) -> None:
        self.process.terminate()
        self.process.wait()
        for port in (self._keys, self._studio):
            os.close(port)

    def __enter__(self) -> Keyboard:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()


def hand_over(program: str, flash: str, erase: bool) -> None:
    def say(**what: object) -> None:
        print(json.dumps(what), flush=True)

    with Keyboard(program, flash, erase) as keyboard:
        said = 0
        orders = b""
        while keyboard.process.poll() is None:
            ready, _, _ = select.select([sys.stdin.fileno(), keyboard._studio], [], [], 0.05)
            if keyboard._studio in ready:
                data = os.read(keyboard._studio, 4096)
                say(studio=base64.b64encode(data).decode())
            if sys.stdin.fileno() in ready:
                more = os.read(sys.stdin.fileno(), 65536)
                if not more:
                    return
                *lines, orders = (orders + more).split(b"\n")
                for line in lines:
                    order = json.loads(line)
                    if "studio" in order:
                        os.write(keyboard._studio, base64.b64decode(order["studio"]))
                    if "press" in order:
                        keyboard.press(*order["press"])
                    if "release" in order:
                        keyboard.release(*order["release"])
            for line in keyboard.log[said:]:
                say(log=line)
                said += 1


if __name__ == "__main__":
    hand_over(sys.argv[1], sys.argv[2], "--erase" in sys.argv)
