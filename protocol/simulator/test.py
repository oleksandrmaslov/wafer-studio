#!/usr/bin/env python3
# Copyright 2026 Oleksandr Maslov
# SPDX-License-Identifier: MIT
"""The protocol against real ZMK. See README.md for how to build the keyboards.

    python3 test.py WITH_THE_MODULE/zephyr/zmk.exe OFFICIAL/zephyr/zmk.exe MESSAGES
"""

import gzip
import importlib
import sys
import tempfile
import zlib
from pathlib import Path

from keyboard import Keyboard

HERE = Path(__file__).parent
FIRMWARE = HERE.parent / "firmware"


def messages(folder: Path):
    """The Python classes of all messages, from the .proto files."""
    from grpc_tools import protoc

    out = tempfile.mkdtemp()
    zmk = folder / "proto" / "zmk"
    for root, files in (
        (zmk, sorted(zmk.glob("*.proto"))),
        (FIRMWARE / "proto" / "wafer", [FIRMWARE / "proto" / "wafer" / "dts.proto"]),
    ):
        done = protoc.main(["", f"-I{root}", f"--python_out={out}", *map(str, files)])
        assert done == 0
    sys.path.insert(0, out)
    return [importlib.import_module(name) for name in ("studio_pb2", "dts_pb2", "keymap_pb2")]


class App:
    def __init__(self, keyboard: Keyboard):
        self.keyboard = keyboard
        self.count = 100
        self.notifications: list = []

    def ask(self, request) -> object:
        self.count += 1
        request.request_id = self.count
        self.keyboard.send(request.SerializeToString())
        while True:
            raw = self.keyboard.receive()
            assert raw is not None, "No answer"
            response = studio.Response.FromString(raw)
            if response.WhichOneof("type") == "notification":
                self.notifications.append(response.notification)
                continue
            return response.request_response

    def find(self) -> int:
        request = studio.Request()
        request.custom.list_custom_subsystems.SetInParent()
        found = self.ask(request).custom.list_custom_subsystems.subsystems
        return {entry.identifier.rstrip("\0"): entry.index for entry in found}["wafer__dts"]

    def call(self, index: int, **what) -> object:
        inner = dts.Request(**what)
        request = studio.Request()
        request.custom.call.subsystem_index = index
        request.custom.call.payload = inner.SerializeToString()
        response = self.ask(request)
        assert response.WhichOneof("subsystem") == "custom", response
        return dts.Response.FromString(response.custom.call.payload)

    def next_notification(self, wait: float = 1):
        if self.notifications:
            return self.notifications.pop(0)
        raw = self.keyboard.receive(wait)
        return raw and studio.Response.FromString(raw).notification


checks: list[bool] = []


def check(what: str, is_right: object, seen: object = "") -> None:
    checks.append(bool(is_right))
    print("ok  " if is_right else "FAIL", what, "" if is_right else f"\n     {seen}")


def official(app: App) -> None:
    """A keyboard without the module answers and goes on."""
    app.keyboard.send(bytes([0x08, 0x63, 0xA2, 0x06, 0x02, 0x0A, 0x00]))
    answer = studio.Response.FromString(app.keyboard.receive()).request_response
    check("official ZMK says it does not know", answer.meta.simple_error == 2, answer)
    check("and forgets which question that was", answer.request_id == 0, answer)
    request = studio.Request()
    request.keymap.get_keymap = True
    check("and goes on", len(app.ask(request).keymap.get_keymap.layers) == 3)


def with_module(app: App) -> None:
    keyboard = app.keyboard
    index = app.find()
    hello = studio.Request()
    hello.custom.call.subsystem_index = index
    hello.custom.call.payload = dts.Request(hello=dts.Hello(version=1)).SerializeToString()
    check("locked: it tells nothing", app.ask(hello).meta.simple_error == 1)
    keyboard.press(3, 4), keyboard.press(3, 7), keyboard.tap(1, 0)
    keyboard.release(3, 7), keyboard.release(3, 4)

    about = app.call(index, hello=dts.Hello(version=9)).about
    app.notifications.clear()
    check("a newer app gets the version that is there", about.version == 1, about)
    names = [document.name for document in about.documents]
    check("three documents", names == ["native_sim.keymap", "native_sim.conf", "zmk.dts"], names)

    texts = []
    for number, document in enumerate(about.documents):
        data = b""
        while len(data) < document.size:
            piece = app.call(index, read=dts.Read(document=number)) if not data else app.call(
                index, read={"document": number, "from": len(data)}
            )
            data += piece.piece.data
        check(f"{document.name} arrives whole", zlib.crc32(data) == document.crc32)
        texts.append(gzip.decompress(data).decode())
    own = HERE / "corne"
    check("the .keymap as it was written", texts[0] == (own / "native_sim.keymap").read_text())
    check("the .conf as it was written", texts[1] == (own / "native_sim.conf").read_text())
    for what in ("My mail", "zmk,combos", "tap_dance_caps", "if-layers = < 0x1 0x2 >"):
        check(f"the devicetree knows {what}", what in texts[2])
    check("with the timing that was changed", "tapping-term-ms = < 0xb4 >" in texts[2])
    check("and nothing about the chip", "flash@" not in texts[2] and "phandle" not in texts[2])

    end = app.call(index, read={"document": 0, "from": 1 << 20})
    check("behind the end there is nothing", end.WhichOneof("response_type") == "problem", end)

    keyboard.press(3, 4)
    check("nobody asked, so it says nothing", app.next_notification(0.4) is None)
    layers = app.call(index, watch=dts.Watch(layers=True)).layers
    check("which layers are on", (layers.on, layers.top) == (0b11, 1), layers)
    keyboard.press(3, 7)
    seen = []
    while note := app.next_notification(0.4):
        state = dts.Notification.FromString(note.custom.custom_notification.payload).layers
        seen.append((state.on, state.top))
    check("two layers open a third, and it tells", seen and seen[-1] == (0b1111, 3), seen)
    keyboard.release(3, 7), keyboard.release(3, 4)
    seen = []
    while note := app.next_notification(0.4):
        state = dts.Notification.FromString(note.custom.custom_notification.payload).layers
        seen.append((state.on, state.top))
    check("and when they are let go", seen and seen[-1] == (0b1, 0), seen)
    app.call(index, watch=dts.Watch(layers=False))
    keyboard.tap(3, 4)
    check("taken back, it is quiet", app.next_notification(0.4) is None)

    request = studio.Request()
    request.keymap.get_keymap = True
    keymap_now = app.ask(request).keymap.get_keymap
    check("the official protocol works next to it", len(keymap_now.layers) == 4)
    check("two spare layers", keymap_now.available_layers == 2, keymap_now.available_layers)


if __name__ == "__main__":
    module, plain, folder = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    studio, dts, keymap = messages(folder)
    with tempfile.TemporaryDirectory() as temporary:
        with Keyboard(plain, f"{temporary}/plain", erase=True) as keyboard:
            official(App(keyboard))
        with Keyboard(module, f"{temporary}/module", erase=True) as keyboard:
            with_module(App(keyboard))
    print(sum(checks), "of", len(checks))
    sys.exit(not all(checks))
