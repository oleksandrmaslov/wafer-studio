#!/usr/bin/env python3
# Copyright 2026 Oleksandr Maslov
# SPDX-License-Identifier: Apache-2.0
"""Writes what Studio knows from ZMK's own files:

    src/boards/boards.json          the demo keyboards
    src/studio/model/zmkKeys.json   every key name of a .keymap file

    git clone https://github.com/zmkfirmware/zmk
    python3 scripts/build-boards.py path/to/zmk
    npx prettier --write src/boards/boards.json src/studio/model/zmkKeys.json

Nothing is typed over by hand. Physical layouts, position maps, default keymaps
and behaviors come out of ZMK's devicetree files, run through the C preprocessor
the way a firmware build does it. The names and parameters of the behaviors come
out of the C sources. Only the keymaps under STUDIO_KEYMAPS are ours, for shapes
ZMK has a layout for but no keyboard. ZMK is MIT, The ZMK Contributors.

To add a keyboard, add a line to BOARDS. Needs Python 3.10 and `cpp`.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "src"
OUT = SRC / "boards/boards.json"
KEYS_OUT = SRC / "studio/model/zmkKeys.json"

# A build with the studio-rpc-usb-uart snippet keeps every stock behavior.
SNIPPET = "#define ZMK_BEHAVIORS_KEEP_ALL\n"
# Two things Zephyr's own headers would bring.
ZEPHYR = "#define BIT(n) (1 << (n))\n"

# Most shields sit on a nice!nano: Bluetooth and USB.
NICE_NANO = "nicekeyboards/nice_nano/nice_nano_nrf52840_zmk_2_0_0_defconfig"


@dataclass
class Board:
    id: str
    name: str
    note: str
    """What there is to see on it, in a few words."""
    tree: list[str]
    """Devicetree files, in build order, below app/boards or app/dts."""
    keymap: str
    """A .keymap below app/boards, or a name from STUDIO_KEYMAPS."""
    conf: list[str] = field(default_factory=list)
    keyboard_name: str | None = None
    """Only where Kconfig does not have one."""
    layouts: list[str] | None = None
    """Only these layouts, for shapes that have more than anybody wants."""
    on: list[str] = field(default_factory=list)
    """Config that is on although no file of ZMK's says so. Ours only."""


BOARDS = [
    Board("corne", "Corne", "Split, with five or six columns",
          ["shields/corne/corne_left.overlay"], "shields/corne/corne.keymap",
          [NICE_NANO, "shields/corne/corne.conf"]),
    Board("lily58", "Lily58", "Split, with a number row",
          ["shields/lily58/lily58_left.overlay"], "shields/lily58/lily58.keymap",
          [NICE_NANO, "shields/lily58/lily58.conf"]),
    Board("sofle", "Sofle", "Split, with two knobs and lights",
          ["shields/sofle/sofle_left.overlay"], "shields/sofle/sofle.keymap",
          [NICE_NANO, "shields/sofle/sofle.conf"]),
    Board("kyria", "Kyria", "Split, with a large thumb cluster",
          ["shields/kyria/kyria_left.overlay"], "shields/kyria/kyria.keymap",
          [NICE_NANO, "shields/kyria/kyria.conf"]),
    Board("cradio", "Cradio", "The Sweep, with home row holds",
          ["shields/cradio/cradio_left.overlay"], "shields/cradio/cradio.keymap",
          [NICE_NANO, "shields/cradio/cradio.conf"]),
    Board("glove80", "Glove80", "Split and curved, with macros",
          ["moergo/glove80/glove80_lh.dts"], "moergo/glove80/glove80.keymap",
          ["moergo/glove80/glove80_lh_defconfig"], keyboard_name="Glove80"),
    Board("reviung41", "Reviung41", "One piece, turned halves",
          ["shields/reviung41/reviung41.overlay"], "shields/reviung41/reviung41.keymap",
          [NICE_NANO, "shields/reviung41/reviung41.conf"]),
    Board("jian", "Jian", "Split, three ways to build it",
          ["shields/jian/jian_left.overlay"], "shields/jian/jian.keymap",
          [NICE_NANO, "shields/jian/jian.conf"]),
    Board("planck", "Planck", "A plain grid, cable only",
          ["olkb/planck/planck_stm32f303xc_zmk.dts"], "olkb/planck/planck.keymap",
          ["olkb/planck/planck_stm32f303xc_zmk_6_0_0_defconfig"]),
    Board("bt60", "BT60", "60 percent, ANSI, ISO and more",
          ["polarityworks/bt60/bt60_nrf52840_zmk.dts",
           "polarityworks/bt60/bt60_nrf52840_zmk_2_0_0.overlay"],
          "polarityworks/bt60/bt60_2_0_0.keymap",
          ["polarityworks/bt60/bt60_nrf52840_zmk_2_0_0_defconfig"]),
    Board("tofu65", "Tofu65", "65 percent, cable only",
          ["kbdfans/tofu65/tofu65_rp2040_zmk.dts"], "kbdfans/tofu65/tofu65.keymap",
          ["kbdfans/tofu65/tofu65_rp2040_zmk_defconfig"]),
    Board("tkl", "TKL", "Everything ZMK can do, switched on",
          ["layouts/common/tkl/ansi.dtsi"], "tkl",
          keyboard_name="TKL",
          on=["ZMK_BLE", "ZMK_USB", "ZMK_RGB_UNDERGLOW", "ZMK_BACKLIGHT",
              "ZMK_POINTING", "ZMK_PM_SOFT_OFF"]),
    Board("numpad", "Number pad", "Three shapes of one pad",
          ["layouts/common/numpad/21_key.dtsi", "layouts/common/numpad/17_key.dtsi",
           "layouts/common/numpad/24_key.dtsi"], "numpad",
          keyboard_name="Number pad", on=["ZMK_BLE", "ZMK_USB"]),
    Board("bdn9", "BDN9", "Nine keys and very little built in",
          ["keebio/bdn9/bdn9_stm32f072xb_zmk.dts"], "keebio/bdn9/bdn9.keymap",
          ["keebio/bdn9/bdn9_stm32f072xb_zmk_defconfig", "keebio/bdn9/bdn9.conf"]),
]

STUDIO_KEYMAPS = {
    # The one keyboard here on which nothing is missing.
    "tkl": """
#include <behaviors.dtsi>
#include <dt-bindings/zmk/keys.h>
#include <dt-bindings/zmk/bt.h>
#include <dt-bindings/zmk/outputs.h>
#include <dt-bindings/zmk/rgb.h>
#include <dt-bindings/zmk/backlight.h>
#include <dt-bindings/zmk/ext_power.h>
#include <dt-bindings/zmk/pointing.h>
#define FN 1
#define MOUSE 2
/ {
    chosen { zmk,physical-layout = &layout_tkl_ansi; };
    behaviors {
        caps_esc: caps_escape {
            compatible = "zmk,behavior-tap-dance";
            display-name = "Esc or Caps";
            #binding-cells = <0>;
            bindings = <&kp ESC>, <&kp CAPS>;
        };
        bspc_del: backspace_delete {
            compatible = "zmk,behavior-mod-morph";
            display-name = "Backspace or Del";
            #binding-cells = <0>;
            bindings = <&kp BACKSPACE>, <&kp DELETE>;
            mods = <(MOD_LSFT|MOD_RSFT)>;
        };
        mouse_tap: mouse_layer_tap {
            compatible = "zmk,behavior-hold-tap";
            display-name = "Quick Layer-Tap";
            #binding-cells = <2>;
            bindings = <&mo>, <&kp>;
        };
    };
    macros {
        ZMK_MACRO(paste_plain,
            display-name = "Paste plain";
            bindings = <&kp LC(LS(V))>;
        )
    };
    keymap {
        compatible = "zmk,keymap";
        base {
            display-name = "Base";
            bindings = <
&kp ESC &kp F1 &kp F2 &kp F3 &kp F4 &kp F5 &kp F6 &kp F7 &kp F8 &kp F9 &kp F10 &kp F11 &kp F12 &kp PSCRN &kp SLCK &kp PAUSE_BREAK
&kp GRAVE &kp N1 &kp N2 &kp N3 &kp N4 &kp N5 &kp N6 &kp N7 &kp N8 &kp N9 &kp N0 &kp MINUS &kp EQUAL &bspc_del &kp INS &kp HOME &kp PG_UP
&kp TAB &kp Q &kp W &kp E &kp R &kp T &kp Y &kp U &kp I &kp O &kp P &kp LBKT &kp RBKT &kp BSLH &kp DEL &kp END &kp PG_DN
&caps_esc &kp A &kp S &kp D &kp F &kp G &kp H &kp J &kp K &kp L &mouse_tap MOUSE SEMI &kp SQT &kp RET
&kp LSHFT &kp Z &kp X &kp C &kp V &kp B &kp N &kp M &kp COMMA &kp DOT &kp FSLH &mt RSHFT RET &kp UP
&kp LCTRL &kp LGUI &kp LALT &kp SPACE &sk RALT &mo FN &kp K_APP &kp RCTRL &kp LEFT &kp DOWN &kp RIGHT
            >;
        };
        fn {
            display-name = "Fn";
            bindings = <
&studio_unlock &bt BT_SEL 0 &bt BT_SEL 1 &bt BT_SEL 2 &bt BT_SEL 3 &bt BT_NXT &bt BT_CLR &out OUT_TOG &kp C_PREV &kp C_PP &kp C_NEXT &kp C_BRI_DN &kp C_BRI_UP &bootloader &sys_reset &soft_off
&gresc &trans &trans &trans &trans &trans &trans &trans &trans &trans &trans &kp C_VOL_DN &kp C_VOL_UP &kp C_MUTE &bl BL_INC &bl BL_TOG &rgb_ug RGB_BRI
&trans &trans &kp UP &trans &trans &trans &trans &trans &trans &trans &trans &trans &trans &paste_plain &bl BL_DEC &bl BL_CYCLE &rgb_ug RGB_BRD
&caps_word &kp LEFT &kp DOWN &kp RIGHT &trans &trans &trans &trans &trans &trans &trans &trans &key_repeat
&kt LSHFT &rgb_ug RGB_HUD &rgb_ug RGB_HUI &rgb_ug RGB_SAD &rgb_ug RGB_SAI &rgb_ug RGB_EFR &rgb_ug RGB_EFF &rgb_ug RGB_SPD &rgb_ug RGB_SPI &trans &trans &rgb_ug RGB_TOG &kp PG_UP
&trans &trans &ext_power EP_TOG &tog MOUSE &sl MOUSE &trans &to MOUSE &trans &kp HOME &kp PG_DN &kp END
            >;
        };
        mouse {
            display-name = "Mouse";
            bindings = <
&to 0 &none &none &none &none &none &none &none &none &none &none &none &none &none &none &none
&trans &none &none &none &none &none &none &none &none &none &none &none &none &trans &none &none &none
&trans &mkp MB4 &mmv MOVE_UP &mkp MB5 &msc SCRL_UP &none &none &none &none &none &none &none &none &none &none &none &none
&trans &mmv MOVE_LEFT &mmv MOVE_DOWN &mmv MOVE_RIGHT &msc SCRL_DOWN &none &none &mkp LCLK &mkp MCLK &mkp RCLK &trans &none &trans
&trans &none &none &none &none &none &none &none &none &none &none &trans &mmv MOVE_UP
&trans &trans &trans &mkp LCLK &trans &trans &trans &trans &mmv MOVE_LEFT &mmv MOVE_DOWN &mmv MOVE_RIGHT
            >;
        };
    };
};
""",
    "numpad": """
#include <behaviors.dtsi>
#include <dt-bindings/zmk/keys.h>
#include <dt-bindings/zmk/bt.h>
#include <dt-bindings/zmk/outputs.h>
/ {
    chosen { zmk,physical-layout = &layout_numpad_21_key; };
    keymap {
        compatible = "zmk,keymap";
        numbers {
            display-name = "Numbers";
            bindings = <
&kp ESC &kp TAB &kp EQUAL &kp BSPC
&lt 1 KP_NUM &kp KP_DIVIDE &kp KP_MULTIPLY &kp KP_MINUS
&kp KP_N7 &kp KP_N8 &kp KP_N9 &kp KP_PLUS
&kp KP_N4 &kp KP_N5 &kp KP_N6
&kp KP_N1 &kp KP_N2 &kp KP_N3 &kp KP_ENTER
&kp KP_N0 &kp KP_DOT
            >;
        };
        around {
            display-name = "Around";
            bindings = <
&studio_unlock &bt BT_NXT &bt BT_CLR &out OUT_TOG
&trans &kp C_PREV &kp C_PP &kp C_NEXT
&kp HOME &kp UP &kp PG_UP &kp C_VOL_UP
&kp LEFT &kp C_MUTE &kp RIGHT
&kp END &kp DOWN &kp PG_DN &kp C_VOL_DN
&kp INS &kp DEL
            >;
        };
    };
};
""",
}

# ---- The preprocessor ---------------------------------------------------------


class Cpp:
    """Runs cpp over ZMK's files. Headers of Zephyr that are not here are empty."""

    def __init__(self, app: Path):
        self.app = app
        self.boards = app / "boards"
        self.stubs = Path(tempfile.mkdtemp(prefix="zmk-stubs-"))

    def run(self, text: str, folders: list[Path]) -> str:
        where = [*folders, self.app / "include", self.app / "dts", self.boards, self.stubs]
        for _ in range(60):
            done = subprocess.run(
                ["cpp", "-P", "-nostdinc", "-undef", "-D__DTS__",
                 "-x", "assembler-with-cpp",
                 *(f"-I{folder}" for folder in where), "-"],
                input=text, capture_output=True, text=True, check=False,
            )
            if done.returncode == 0:
                return done.stdout
            gone = re.search(r"fatal error: (.+?): No such file", done.stderr)
            if not gone:
                raise SystemExit(done.stderr)
            stub = self.stubs / re.sub(r"\.\./", "", gone[1])
            stub.parent.mkdir(parents=True, exist_ok=True)
            stub.touch()
        raise SystemExit("cpp keeps asking for more headers")


# ---- Devicetree -----------------------------------------------------------------


@dataclass
class Node:
    name: str
    labels: list[str] = field(default_factory=list)
    props: dict[str, list] = field(default_factory=dict)
    children: dict[str, "Node"] = field(default_factory=dict)
    omit: bool = False

    @property
    def ref(self) -> str:
        return self.labels[0] if self.labels else self.name

    def text(self, prop: str) -> str | None:
        for kind, value in self.props.get(prop, []):
            if kind == "text":
                return value
        return None

    def compatible(self) -> list[str]:
        return [value for kind, value in self.props.get("compatible", []) if kind == "text"]

    def is_okay(self) -> bool:
        return (self.text("status") or "okay") == "okay"

    def walk(self):
        yield self
        for child in self.children.values():
            yield from child.walk()


NAME = re.compile(r"[\w,.+?#@-]+")


class Tree:
    """As much of dtc as it takes to read a keyboard."""

    def __init__(self, text: str):
        self.text = re.sub(r"/\*.*?\*/|//[^\n]*", " ", text, flags=re.S)
        self.at = 0
        self.root = Node("/")
        self.labels: dict[str, Node] = {}
        while self.peek():
            if self.take("/dts-v1/") or self.take("/plugin/") or self.take(";"):
                continue
            if self.take("/ {") or self.take("/{"):
                self.body(self.root)
                continue
            deleted = self.take("/delete-node/")
            omit = self.take("/omit-if-no-ref/")
            labels = []
            while self.peek() not in ("&", "{", ""):
                labels.append(self.word())
                self.expect(":")
            if not self.take("&"):
                raise SystemExit(f"devicetree: {self.text[self.at:self.at + 80]!r}")
            node = self.labels.setdefault(self.word(), Node("elsewhere"))
            for label in labels:
                self.labels[label] = node
            if deleted:
                node.props["status"] = [("text", "deleted")]
            elif omit:
                node.omit = True
            else:
                self.expect("{")
                self.body(node)

    def peek(self) -> str:
        while self.at < len(self.text) and self.text[self.at].isspace():
            self.at += 1
        return self.text[self.at:self.at + 1]

    def take(self, what: str) -> bool:
        self.peek()
        if self.text.startswith(what, self.at):
            self.at += len(what)
            return True
        return False

    def expect(self, what: str):
        if not self.take(what):
            raise SystemExit(f"devicetree: no {what!r} in {self.text[self.at:self.at + 80]!r}")

    def word(self) -> str:
        self.peek()
        found = NAME.match(self.text, self.at)
        if not found:
            raise SystemExit(f"devicetree: no name in {self.text[self.at:self.at + 80]!r}")
        self.at = found.end()
        return found[0]

    def body(self, node: Node):
        while not self.take("}"):
            if self.take(";"):
                continue
            if self.take("/delete-node/"):
                node.children.pop(self.word(), None)
                continue
            if self.take("/delete-property/"):
                node.props.pop(self.word(), None)
                continue
            omit = self.take("/omit-if-no-ref/")
            labels = []
            name = self.word()
            while self.take(":"):
                labels.append(name)
                name = self.word()
            if self.take("{"):
                child = node.children.setdefault(name, Node(name))
                child.omit = child.omit or omit
                child.labels += [label for label in labels if label not in child.labels]
                for label in labels:
                    self.labels[label] = child
                self.body(child)
            elif self.take("="):
                node.props[name] = self.values()
            else:
                node.props[name] = []
        self.take(";")

    def values(self) -> list:
        out: list = []
        while not self.take(";"):
            if self.take(","):
                continue
            if self.take('"'):
                end = self.text.index('"', self.at)
                out.append(("text", self.text[self.at:end]))
                self.at = end + 1
            elif self.take("<"):
                out += self.cells()
            elif self.take("["):
                self.at = self.text.index("]", self.at) + 1
            elif self.take("&"):
                out.append(("ref", self.word()))
            else:
                self.word()
        return out

    def cells(self) -> list:
        out: list = []
        while not self.take(">"):
            if self.take("&"):
                out.append(("ref", self.word()))
            elif self.peek() == "(":
                start, depth = self.at, 0
                while True:
                    depth += {"(": 1, ")": -1}.get(self.text[self.at], 0)
                    self.at += 1
                    if depth == 0:
                        break
                out.append(("cell", evaluate(self.text[start:self.at])))
            else:
                out.append(("cell", evaluate(self.word())))
        return out


def evaluate(expression: str):
    """A constant of the preprocessor. None for a name nobody has defined."""
    if not re.fullmatch(r"[\d\sa-fA-FxX()|&~<>+\-*/%^]+", expression):
        return None
    # A leading zero means octal in C and nothing at all in Python.
    expression = re.sub(r"\b0+(?=[0-7]+\b)", "0o", expression)
    try:
        return int(eval(expression, {"__builtins__": {}})) & 0xFFFFFFFF  # noqa: S307
    except (SyntaxError, NameError, TypeError):
        return None


# ---- What a behavior says about itself ---------------------------------------------


class Behaviors:
    """Parameters, from app/src/behaviors/*.c, in the way each driver answers.

    A set is [param1 values, param2 values]. A value is [name, "key"], [name,
    "layer"], [name, constant] or [name, min, max].
    """

    def __init__(self, cpp: Cpp):
        self.cpp = cpp
        self.sets: dict[str, list] = {}
        for path in sorted((cpp.app / "src/behaviors").glob("behavior_*.c")):
            source = path.read_text()
            compat = re.search(r"#define DT_DRV_COMPAT (\w+)", source)
            if compat:
                self.sets["zmk," + compat[1].removeprefix("zmk_").replace("_", "-")] = self.read(source)

    def read(self, source: str) -> list:
        plain = re.sub(r"/\*.*?\*/|//[^\n]*", " ", source, flags=re.S)
        values = {
            name: [self.value(entry) for entry in split_entries(body)]
            for name, body in re.findall(
                r"struct behavior_parameter_value_metadata (\w+)\[\] = \{(.*?)\};", plain, re.S)
        }
        named = {}
        for name, many, body in re.findall(
                r"struct behavior_parameter_metadata_set (\w+)(\[\])? = \{(.*?)\};", plain, re.S):
            if many and ".param1_values" not in body:
                named[name] = [named[one][0] for one in re.findall(r"\w+", body)]
            else:
                pick = [re.search(rf"\.param{n}_values = (\w+)", body) for n in (1, 2)]
                named[name] = [[values[found[1]] if found else [] for found in pick]]
        last = re.search(r"struct behavior_parameter_metadata metadata = \{.*?\.sets = &?(\w+)", plain, re.S)
        return named[last[1]] if last else []

    def value(self, entry: str) -> list:
        name = re.search(r'\.display_name = "([^"]*)"', entry)[1]
        kind = re.search(r"\.type = BEHAVIOR_PARAMETER_VALUE_TYPE_(\w+)", entry)[1]
        if kind == "HID_USAGE":
            return [name, "key"]
        if kind == "LAYER_ID":
            return [name, "layer"]
        if kind == "RANGE":
            return [name, *(self.constant(re.search(rf"\.{end} = (\w+)", entry)[1])
                            for end in ("min", "max"))]
        return [name, self.constant(re.search(r"\.value = (\w+)", entry)[1])]

    def constant(self, name: str) -> int:
        # Five profiles is what every default build has. ZMK reports 0 to 5.
        folder = self.cpp.app / "include/dt-bindings/zmk"
        headers = "".join(f"#include <dt-bindings/zmk/{one.name}>\n" for one in sorted(folder.glob("*.h")))
        text = self.cpp.run(f"{ZEPHYR}#define ZMK_BLE_PROFILE_COUNT 5\n{headers}@@ {name}", [])
        found = evaluate(text.rsplit("@@", 1)[1].strip())
        if found is None:
            raise SystemExit(f"{name} is not a number")
        return found

    def of(self, node: Node, tree: Tree) -> list:
        """What get_parameter_metadata answers for this node."""
        compat = node.compatible()[0]
        bound = [tree.labels[value] for kind, value in node.props.get("bindings", []) if kind == "ref"]
        if compat == "zmk,behavior-hold-tap":
            first = [(self.of(child, tree) or [[[], []]])[0][0] for child in bound[:2]]
            return [first]
        if compat == "zmk,behavior-sticky-key":
            return self.of(bound[0], tree)
        if compat == "zmk,behavior-macro":
            return [[[], []]]
        if compat.startswith("zmk,behavior-macro"):
            raise SystemExit(f"&{node.ref}: macros with parameters are not read yet")
        return self.sets.get(compat, [])


def split_entries(body: str) -> list[str]:
    out, depth, start = [], 0, 0
    for at, letter in enumerate(body):
        if letter == "{":
            if depth == 0:
                start = at
            depth += 1
        elif letter == "}":
            depth -= 1
            if depth == 0:
                out.append(body[start:at + 1])
    return out


# The drivers that are only built with a setting. All others always are.
NEEDS = {
    "zmk,behavior-bluetooth": "ZMK_BLE",
    "zmk,behavior-rgb-underglow": "ZMK_RGB_UNDERGLOW",
    "zmk,behavior-backlight": "ZMK_BACKLIGHT",
    "zmk,behavior-mouse-key-press": "ZMK_POINTING",
    "zmk,behavior-input-two-axis": "ZMK_POINTING",
    "zmk,behavior-soft-off": "ZMK_PM_SOFT_OFF",
}

# ---- A keyboard ---------------------------------------------------------------------


def settings(cpp: Cpp, board: Board) -> set[str]:
    out = set(board.on)
    for path in board.conf:
        out |= set(re.findall(r"^CONFIG_(\w+)=y", (cpp.boards / path).read_text(), re.M))
    return out


def device_name(cpp: Cpp, board: Board) -> str:
    if board.keyboard_name:
        return board.keyboard_name
    text = (cpp.boards / board.keymap).with_name("Kconfig.defconfig").read_text()
    return re.search(r'config ZMK_KEYBOARD_NAME\s+default "([^"]+)"', text)[1]


def kept(tree: Tree, keymap: Node) -> set[int]:
    """The nodes that stay: all but the ones marked to go when nobody uses them."""
    queue = [node for node in tree.root.walk() if not node.omit and node is not keymap]
    queue += keymap.walk()
    seen = {id(node) for node in queue}
    while queue:
        for values in queue.pop().props.values():
            for kind, value in values:
                node = tree.labels.get(value) if kind == "ref" else None
                if node and id(node) not in seen:
                    seen.add(id(node))
                    queue.append(node)
    return seen


def read_bindings(node: Node, tree: Tree) -> list[tuple[Node, list[int]]]:
    cells = node.props["bindings"]
    out, at = [], 0
    while at < len(cells):
        kind, value = cells[at]
        if kind != "ref" or value not in tree.labels:
            raise SystemExit(f"{node.name}: {cells[at]} is not a behavior")
        behavior = tree.labels[value]
        count = behavior.props["#binding-cells"][0][1]
        params = [cell for _, cell in cells[at + 1:at + 1 + count]]
        if len(params) != count or None in params:
            raise SystemExit(f"{node.name}: &{value} {params} cannot be read")
        out.append((behavior, params))
        at += 1 + count
    return out


def position_map(tree: Tree, layouts: list[Node], stock: int, chosen: int, length: int) -> list[int]:
    """zmk_physical_layouts_get_position_map: where each key was in the stock layout."""
    maps, complete = {}, False
    for node in tree.root.walk():
        if "zmk,physical-layout-position-map" in node.compatible():
            complete = "complete" in node.props
            for entry in node.children.values():
                layout = tree.labels[entry.props["physical-layout"][0][1]]
                maps[id(layout)] = [cell for _, cell in entry.props["positions"]]
    source, target = maps.get(id(layouts[stock])), maps.get(id(layouts[chosen]))
    old, new = keys_of(layouts[stock]), keys_of(layouts[chosen])
    out = []
    for position in range(length if source and target else len(new)):
        found = -1
        if source and target and position in target:
            found = source[target.index(position)]
        elif not complete and position < len(new):
            found = next((index for index, key in enumerate(old) if key[2:4] == new[position][2:4]), -1)
        out.append(found)
    return out


def keys_of(layout: Node) -> list[list[int]]:
    cells = [cell for kind, cell in layout.props["keys"] if kind == "cell"]
    signed = [cell - (1 << 32) if cell >= 1 << 31 else cell for cell in cells]
    return [signed[at:at + 7] for at in range(0, len(signed), 7)]


def build(cpp: Cpp, behaviors: Behaviors, board: Board, stock: dict) -> dict:
    ours = board.keymap in STUDIO_KEYMAPS
    files = board.tree if ours else [*board.tree, board.keymap]
    folders = [(cpp.boards / path).parent for path in files]
    text = SNIPPET + ZEPHYR + "".join(f"#include <{path}>\n" for path in files)
    tree = Tree(cpp.run(text + (STUDIO_KEYMAPS[board.keymap] if ours else ""), folders))
    config = settings(cpp, board)

    # Layouts. The chosen one comes first in the list only if it does in ZMK.
    layouts = [node for node in tree.root.walk()
               if "zmk,physical-layout" in node.compatible() and node.is_okay()
               and (not board.layouts or node.ref in board.layouts)]
    chosen = tree.root.children["chosen"].props.get("zmk,physical-layout")
    active = layouts.index(tree.labels[chosen[0][1]]) if chosen else 0
    longest = max(len(keys_of(layout)) for layout in layouts)
    entries = []
    for index, layout in enumerate(layouts):
        entry = {"name": layout.text("display-name") or f"Layout #{index}",
                 "keys": ",".join(write_key(key) for key in keys_of(layout))}
        if index != active:
            entry["from"] = " ".join(map(str, position_map(tree, layouts, active, index, longest)))
        entries.append(entry)

    # Keymap.
    keymap = next(node for node in tree.root.walk() if "zmk,keymap" in node.compatible())
    stay = kept(tree, keymap)
    count = len(keys_of(layouts[active]))
    layers, used = [], set()
    for layer in keymap.children.values():
        if "bindings" not in layer.props:
            continue
        bindings = read_bindings(layer, tree)
        if len(bindings) != count:
            print(f"  {board.id}: layer {layer.name} has {len(bindings)} bindings for {count} keys")
            if len(bindings) < count:
                raise SystemExit("that is too few")
        used |= {id(node) for node, _ in bindings[:count]}
        layers.append({
            "name": layer.text("display-name") or layer.text("label") or "",
            "bindings": " ".join(
                ":".join([node.ref, *(f"{param:x}" for param in params)])
                for node, params in bindings[:count]),
        })

    # Behaviors, as this firmware would list them.
    listed, own, off = [], {}, []
    for node in tree.root.walk():
        compat = (node.compatible() or [""])[0]
        if not compat.startswith("zmk,behavior-") or id(node) not in stay:
            continue
        need = NEEDS.get(compat)
        if need and need not in config:
            if id(node) not in used:
                continue
            off.append(node.ref)
        listed.append(node.ref)
        # Without a display name ZMK reports the name of the node.
        entry = {"name": node.text("display-name") or node.name, "sets": behaviors.of(node, tree)}
        if stock.setdefault(node.ref, entry) != entry:
            own[node.ref] = entry

    out = {
        "id": board.id,
        "name": board.name,
        "device": device_name(cpp, board),
        "note": board.note,
        "source": "studio" if ours else "zmk",
        "usbOnly": "ZMK_BLE" not in config,
        "active": active,
        "layouts": entries,
        "behaviors": " ".join(listed),
        "layers": layers,
    }
    if own:
        out["own"] = own
    if off:
        out["off"] = " ".join(off)
    knobs = {cell for layer in keymap.children.values()
             for kind, cell in layer.props.get("sensor-bindings", []) if kind == "ref"}
    print(f"{board.id:10} {count:3} keys, {len(layouts)} layouts, {len(layers)} layers, "
          f"{len(listed)} behaviors{', knobs' if knobs else ''}{', not in the default build: ' + ' '.join(off) if off else ''}")
    return out


def write_key(key: list[int]) -> str:
    """x y w h r rx ry, and what is usual at the end is left out."""
    width, height, x, y, r, rx, ry = key
    out = [x, y]
    if r:
        out += [width, height, r, rx, ry]
    elif (width, height) != (100, 100):
        out += [width, height]
    return " ".join(map(str, out))


def key_names(cpp: Cpp) -> tuple[str, str]:
    """All names in keys.h by what they stand for, and the ones ZMK gives up."""
    text = (cpp.app / "include/dt-bindings/zmk/keys.h").read_text()
    lines = re.findall(r"^#define ([A-Z]\w*) (.*)$", text, re.M)
    values = cpp.run("#include <dt-bindings/zmk/keys.h>\n" + "".join(
        f'@@ "{name}" {name}\n' for name, _ in lines), [])
    good: dict[int, list[str]] = {}
    old: dict[int, list[str]] = {}
    for (name, rest), value in zip(lines, re.findall(r'^@@ "\w+" (.*)$', values, re.M), strict=True):
        usage = evaluate(value.strip())
        if usage is None:
            raise SystemExit(f"{name} is not a number")
        (old if "DEPRECATED" in rest else good).setdefault(usage, []).append(name)
    return tuple("|".join(" ".join([f"{usage:x}", *names]) for usage, names in sorted(table.items()))
                 for table in (good, old))


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    zmk = Path(sys.argv[1]).resolve()
    cpp = Cpp(zmk / "app")
    behaviors = Behaviors(cpp)
    stock: dict = {}
    boards = [build(cpp, behaviors, board, stock) for board in BOARDS]
    commit = subprocess.run(["git", "-C", str(zmk), "rev-parse", "--short", "HEAD"],
                            capture_output=True, text=True, check=False).stdout.strip()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "about": "Layouts and default keymaps from ZMK, MIT, The ZMK Contributors. "
                 "Written by scripts/build-boards.py, do not edit.",
        "zmk": commit,
        "behaviors": stock,
        "boards": boards,
    }, ensure_ascii=False, separators=(",", ":")) + "\n")
    names, old = key_names(cpp)
    KEYS_OUT.write_text(json.dumps({
        "about": "Names of keys from keys.h of ZMK, MIT, The ZMK Contributors. "
                 "Written by scripts/build-boards.py, do not edit.",
        "zmk": commit,
        "names": names,
        "old": old,
    }, separators=(",", ":")) + "\n")
    for path in (OUT, KEYS_OUT):
        print(f"{path}: {path.stat().st_size / 1000:.0f} KB")


if __name__ == "__main__":
    main()
