#!/usr/bin/env python3
# Copyright 2026 Oleksandr Maslov
# SPDX-License-Identifier: Apache-2.0
"""Writes the gallery of layouts, src/layouts/layouts.json, from src/layouts/list.txt.

    python3 scripts/build-layouts.py path/to/zmk path/to/an/empty/folder [stars.json]

The list has one line for each layout: a repository on GitHub and the .keymap in it.
Each repository is fetched once into the folder. Every keymap goes through the C
preprocessor with ZMK's own headers, the way a firmware build does it, and behaviors
that somebody made are followed to what they do. Nothing of it is run.

A layout only gets in when its author allows it: with a licence for the repository, or
with a line in the file itself. Whoever is left out, and why, is printed.

How popular one is, is the number of stars of its repository. It comes from a file like
{"owner/name": {"stars": 12}}, and stays as it was without one:

    gh api repos/owner/name --jq '{(.full_name): {stars: .stargazers_count}}'

Needs Python 3.10, git and cpp.
"""

from __future__ import annotations

import ast
import collections
import json
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "src"
LIST = SRC / "layouts/list.txt"
OUT = SRC / "layouts/layouts.json"
BOARDS = json.loads((SRC / "boards/boards.json").read_text())["boards"]

# Collections of macros that many keymaps include.
HELPERS = {"urob/zmk-helpers": "include", "manna-harbour/miryoku_zmk": "."}
FREE = {"MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD",
        "CC0-1.0", "Unlicense"}

LETTERS = {
    "QWERTY": "qwertyuiop asdfghjkl; zxcvbnm,./",
    "QWERTZ": "qwertzuiop asdfghjkl; yxcvbnm,./",
    "AZERTY": "azertyuiop qsdfghjklm wxcvbn,;:!",
    "Colemak": "qwfpgjluy; arstdhneio zxcvbkm,./",
    "Colemak-DH": "qwfpbjluy; arstgmneio zxcdvkh,./",
    "Dvorak": "',.pyfgcrl aoeuidhtns ;qjkxbmwvz",
    "Workman": "qdrwbjfup; ashtgyneoi zxmcvkl,./",
    "Graphite": "bldwz'foujy nrtsgyhaei qxmcvkp.-/",
    "Gallium": "bldcvjyou, nrtsgphaei xqmwzkf';.",
    "Canary": "wlypbzfou' crstgmneia qjvdkxh/,.",
    "Sturdy": "vmlcpxfouj strdgynaei zkqgwbh';.",
    "Engram": "byou'\"ldwv ciea,.htsn gxjk-?rmfp",
}


def git(folder: Path, *args: str) -> bytes:
    return subprocess.run(["git", "-C", str(folder), *args],
                          capture_output=True).stdout


def fetch(cache: Path, repo: str) -> Path:
    folder = cache / (repo.replace("/", "_") + "__")
    if not (folder / ".git").is_dir():
        subprocess.run(
            ["git", "clone", "-q", "--depth", "1", "--no-checkout",
             "--filter=blob:limit=150k", f"https://github.com/{repo}", str(folder)],
            check=True, timeout=120, env={"GIT_TERMINAL_PROMPT": "0", "PATH": "/usr/bin:/bin:/usr/local/bin"})
    return folder


# ---- Whether we may ----------------------------------------------------------------------

def licence(folder: Path, names: list[str], source: str):
    """(SPDX name, whose) or why not."""
    file = next((name for name in names
                 if re.match(r"(?i)(un)?licen[cs]e|copying", name)), None)
    text = git(folder, "show", f"HEAD:{file}").decode("utf8", "replace") if file else ""
    known = (
        "MIT" if "Permission is hereby granted, free of charge" in text else
        "Apache-2.0" if "Apache License" in text else
        "Unlicense" if "released into the public domain" in text else
        "CC0-1.0" if "CC0" in text else
        "other" if text.strip() else None)
    if known == "other":
        return None, "a licence that does not fit"
    if not known:
        line = re.search(r"SPDX-License-Identifier:\s*([\w.+-]+)", source[:3000])
        known = line.group(1) if line and line.group(1) in FREE else None
        text = source[:3000]
    if not known:
        return None, "no licence"
    whose = re.search(r"Copyright\s*(?:\(c\)|©)?\s*((?:\d{4}|\[|<|,|-|\s)*[^\n*]*)", text)
    return known, (whose.group(1).strip(" */") if whose else "")


# ---- Reading a keymap ---------------------------------------------------------------------

Node = tuple[str, str, str, list]


def nodes(text: str) -> list[Node]:
    """(name, label, properties, children) of a preprocessed devicetree."""
    stack: list = [("root", "", [], [])]
    buffer, quoted = "", False

    def close():
        name, label, props, children = stack.pop()
        stack[-1][3].append((name, label, "".join(props), children))

    for char in text:
        if char == '"':
            quoted = not quoted
        if quoted or char not in "{}":
            buffer += char
        elif char == "{":
            head = re.search(
                r"(?:([\w-]+)\s*:\s*)?(&?[\w,.+@/-]+|&\{[^}]*\})\s*$", buffer)
            stack[-1][2].append(buffer[:head.start()] if head else buffer)
            stack.append((head.group(2) if head else "?",
                          (head.group(1) or "") if head else "", [], []))
            buffer = ""
        else:
            stack[-1][2].append(buffer)
            buffer = ""
            if len(stack) > 1:
                close()
    while len(stack) > 1:
        close()
    return stack[0][3]


def every(tree: list[Node]):
    for node in tree:
        yield node
        yield from every(node[3])


def prop(props: str, name: str) -> str | None:
    found = re.search(r"(?<![\w-])" + re.escape(name) + r"\s*=\s*([^;]*);", props)
    return found.group(1) if found else None


def cells(value: str | None) -> list[tuple[str, str]]:
    text = " ".join(re.findall(r"<([^>]*)>", value or ""))
    out = []
    for part in re.split(r"&(?=[A-Za-z_])", text)[1:]:
        name, _, rest = part.partition(" ")
        out.append((name.strip().rstrip(","), rest.strip().rstrip(",").strip()))
    return out


def words(text: str) -> list[str]:
    """Splits values, but not inside brackets."""
    out, depth, word = [], 0, ""
    for char in text:
        depth += (char == "(") - (char == ")")
        if char in " \t\n," and depth == 0:
            if word:
                out.append(word)
            word = ""
        else:
            word += char
    return out + [word] if word else out


ALLOWED = (ast.Expression, ast.BinOp, ast.UnaryOp, ast.Constant, ast.Add, ast.Sub,
           ast.Mult, ast.LShift, ast.RShift, ast.BitOr, ast.BitAnd, ast.USub, ast.Invert)


def number(text: str | None) -> int | None:
    """A sum of numbers, as the compiler sees it. Anything else is not read."""
    try:
        tree = ast.parse((text or "").strip(), mode="eval")
        if not all(isinstance(node, ALLOWED) for node in ast.walk(tree)):
            return None
        return int(eval(compile(tree, "", "eval"), {"__builtins__": {}})) & 0xFFFFFFFF
    except (SyntaxError, ValueError, TypeError, MemoryError):
        return None


def preprocess(folder: Path, names: list[str], file: str, include: list[str]) -> str:
    """The keymap with everything it includes, as text."""
    wanted = [name for name in names if re.search(r"\.(keymap|dtsi|h|overlay)$", name)]
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        by_name = {}
        for name in wanted[:600]:
            data = git(folder, "show", f"HEAD:{name}")
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            by_name[path.name] = path
        source = root / file
        # BIT comes from Zephyr, ZMK's mouse buttons are made of it.
        command = ["cpp", "-nostdinc", "-undef", "-D__DTS__", "-DBIT(n)=(1<<(n))",
                   "-P", "-x", "assembler-with-cpp", "-I", str(source.parent), "-I", str(root),
                   "-I", str(root / "config"), *include, str(source)]
        missing = set()
        while True:
            run = subprocess.run(command, capture_output=True, text=True,
                                 errors="replace", timeout=60)
            gone = re.search(r"fatal error: (\S+): No such file", run.stderr)
            if not gone or gone.group(1) in missing or len(missing) > 25:
                break
            missing.add(gone.group(1))
            if ".." in gone.group(1):
                break
            stub = root / gone.group(1).lstrip("./")
            stub.parent.mkdir(parents=True, exist_ok=True)
            other = by_name.get(stub.name)
            stub.write_text(f'#include "{other}"\n' if other and other != stub else "\n")
        return re.sub(r"/\*.*?\*/", "", run.stdout, flags=re.S)


# ---- What a key does --------------------------------------------------------------------------

AS_IS = {"kp", "kt", "trans", "none", "mt", "lt", "gresc", "sk", "sl", "mo", "tog",
         "to", "sys_reset", "bootloader", "bt", "ext_power", "out", "caps_word",
         "key_repeat", "studio_unlock", "rgb_ug", "bl", "soft_off", "mkp", "mmv", "msc"}
OLD = {"reset": "sys_reset", "cp": "kp"}


def meaning(name: str, values: list[str], made: dict, depth: int = 0) -> list[str]:
    """What it is when it is tapped, and what when it is held: at most two."""
    name = OLD.get(name, name)
    if name in AS_IS:
        read = [number(value) for value in values]
        if None in read:
            return [f"?{name}"]
        return [":".join([name, *(f"{value:x}" for value in read)])]
    own = made.get(name)
    if not own or depth > 5:
        return [f"?{name}"]
    kind, uses = own
    if "hold-tap" in kind and len(uses) == 2:
        hold = meaning(uses[0][0], values[:1], made, depth + 1)
        tap = meaning(uses[1][0], values[1:2], made, depth + 1)
        return [tap[0], hold[0]]
    if "sticky" in kind and uses:
        read = number(values[0]) if values else None
        ref = "sl" if uses[0][0] == "mo" else "sk"
        return [f"{ref}:{read:x}"] if read is not None else [f"?{name}"]
    if ("tap-dance" in kind or "morph" in kind) and uses:
        return meaning(uses[0][0], words(uses[0][1]) or values, made, depth + 1)
    return [f"?{name}"]


def real(token: str, count: int) -> str:
    """A key for a layer that is not there does nothing, whatever the file says."""
    ref, _, rest = token.partition(":")
    layer, _, usage = rest.partition(":")
    if ref not in ("mo", "lt", "to", "tog", "sl") or int(layer, 16) < count:
        return token
    if ref != "lt":
        return "."
    return usage[-2:] if re.fullmatch(r"700[0-9a-f]{2}", usage) else f"kp:{usage}"


def key(name: str, value: str, made: dict) -> str:
    found = meaning(name, words(value), made)
    tap = found[0]
    if len(found) == 2:
        usage = tap.removeprefix("kp:") if tap.startswith("kp:") else None
        held = found[1]
        if usage and re.fullmatch(r"kp:700e[0-7]", held):
            return f"mt:{held[3:]}:{usage}"
        if usage and held.startswith("mo:"):
            return f"lt:{held[3:]}:{usage}"
    if tap == "trans":
        return "-"
    if tap == "none":
        return "."
    # Plain keys are most of it, so they are written short.
    short = re.fullmatch(r"kp:700([0-9a-f]{2})", tap)
    return short.group(1) if short else tap


# ---- Where the keys are ------------------------------------------------------------------------

QWERTY = LETTERS["QWERTY"].replace(" ", "")
CODES = {**{chr(97 + n): 4 + n for n in range(26)}, ";": 0x33, "'": 0x34, ",": 0x36,
         ".": 0x37, "/": 0x38, "-": 0x2D}


def shapes():
    """Every shape that Studio can draw: where its thirty letters are."""
    for board in BOARDS:
        base = [part.split(":")[-1] for part in board["layers"][0]["bindings"].split()]
        for index, layout in enumerate(board["layouts"]):
            keys = layout["keys"].split(",")
            back = layout.get("from")
            order = ([int(place) for place in back.split()] if back
                     else list(range(len(keys))))
            at = {base[place]: position for position, place in enumerate(order)
                  if 0 <= place < len(base)}
            block = [at.get(f"{0x70000 + CODES[char]:x}") for char in QWERTY]
            # The last few are signs, and not everywhere where they belong.
            if None in block[:19] + block[20:27]:
                continue
            yield {"board": board["id"], "shape": index, "count": len(keys),
                   "block": block, "columns": keys}


SHAPES = list(shapes())
# The same number of keys is not the same keyboard. These need a name.
NAMED = {"planck": r"planck|zlant|grid|ortho|contra|4x12", "jian": r"jian",
         "bt60": r"60|hhkb|bt", "tofu65": r"65|tofu", "tkl": r"tkl|87"}


def shape_for(file: str, layer: list[str]):
    def tapped(token: str) -> str:
        return token.split(":")[-1][-2:]

    for shape in SHAPES:
        if shape["count"] != len(layer):
            continue
        rule = NAMED.get(shape["board"])
        if rule and not re.search(rule, file, re.I):
            continue
        seen = {tapped(layer[place]) for place in shape["block"] if place is not None}
        if len([code for code in seen if re.fullmatch(r"[01][0-9a-f]", code)
                and 4 <= int(code, 16) <= 0x1D]) >= 24:
            return shape
    return None


def alphabet(layer: list[str], block: list[int | None], least: int = 25) -> str:
    def same(rows: str) -> int:
        return sum(place is not None and char in CODES
                   and layer[place].split(":")[-1][-2:] == f"{CODES[char]:02x}"
                   for char, place in zip(rows.replace(" ", ""), block))

    best = max(LETTERS, key=lambda name: same(LETTERS[name]))
    return best if same(LETTERS[best]) >= least else ""


def is_shifted(layer: list[str], block: list[int | None]) -> bool:
    """The letters are in an order that everybody knows, but not where this shape has
    them. Then it is another keyboard with as many keys, and the picture would be wrong."""
    name = {code: char for char, code in CODES.items()}
    tapped = [name.get(int(end, 16), "") for token in layer
              if re.fullmatch(r"(700)?[0-9a-f]{2}", end := token.split(":")[-1])]
    order = [char for char in tapped if char.isalpha()]
    known = any(sum(one == two for one, two in zip(order, filter(str.isalpha, rows))) >= 24
                for rows in LETTERS.values())
    return known and not alphabet(layer, block, 18)


# ---- All of them -----------------------------------------------------------------------------------

def read(cache: Path, include: list[str], line: str):
    repo, _, file = line.partition(" ")
    folder = fetch(cache, repo)
    names = git(folder, "ls-tree", "-r", "--name-only", "HEAD").decode(
        "utf8", "replace").split("\n")
    source = git(folder, "show", f"HEAD:{file}").decode("utf8", "replace")
    if not source:
        return "the file is gone"
    name, whose = licence(folder, [entry for entry in names if "/" not in entry], source)
    if not name:
        return whose
    tree = nodes(preprocess(folder, names, file, include))
    made, layers, combos = {}, [], 0
    for node, label, props, children in every(tree):
        kind = (prop(props, "compatible") or "").strip('" ')
        if "zmk,behavior" in kind:
            made[label or node] = (kind, cells(prop(props, "bindings")))
        if "zmk,combos" in kind or node == "combos":
            combos += len(children)
    for node, _, props, children in every(tree):
        if node != "keymap" and "zmk,keymap" not in (prop(props, "compatible") or ""):
            continue
        for child, _, inner, _ in children:
            bindings = cells(prop(inner, "bindings"))
            if bindings:
                title = prop(inner, "display-name") or prop(inner, "label") or ""
                title = title.strip('" ') or re.sub(
                    r"(?i)[_-]?layer[_-]?|^l_", " ", child).replace("_", " ").strip()
                layers.append((title[:20], [key(*entry, made) for entry in bindings]))
    if not layers:
        return "no layers"
    keys = len(layers[0][1])
    shape = shape_for(file, layers[0][1])
    if not shape:
        return f"no picture for its {keys} keys"
    if is_shifted(layers[0][1], shape["block"]):
        return f"another shape with {keys} keys"
    # Room that somebody kept free says nothing.
    layers = [(title, row) for title, row in layers if len(row) == keys]
    while len(layers) > 1 and sum(token not in "-." for token in layers[-1][1]) < 2:
        layers.pop()
    if len(layers) < 2:
        return "one layer"
    layers = [(title, [real(token, len(layers)) for token in row]) for title, row in layers]
    flat = [token for _, row in layers for token in row]
    base = layers[0][1]
    held = sum(token.startswith("mt:") for token in
               (base[place] for place in shape["block"] if place is not None))
    has = [word for word, test in {
        "holds": held >= 4,
        "sticky": sum(token.startswith("sk:") for token in flat) >= 2,
        "combos": combos > 0,
        "mouse": sum(token[:3] in ("mkp", "mmv", "msc") for token in flat) >= 3,
    }.items() if test]
    return {
        "by": repo.split("/")[0], "repo": repo, "file": file,
        "at": git(folder, "rev-parse", "HEAD").decode().strip(),
        "licence": name, "whose": whose[:80],
        "board": shape["board"], "shape": shape["shape"],
        "letters": alphabet(base, shape["block"]), "has": has, "combos": combos,
        "layers": [[title, " ".join(row)] for title, row in layers],
    }


def main() -> None:
    zmk, cache = Path(sys.argv[1]), Path(sys.argv[2])
    include = ["-I", str(zmk / "app/include"), "-I", str(zmk / "app/dts")]
    for repo, inside in HELPERS.items():
        folder = fetch(cache, repo)
        tree = cache / ("helper_" + repo.replace("/", "_"))
        if not tree.is_dir():
            tree.mkdir()
            subprocess.run(["git", "-C", str(folder), f"--work-tree={tree}",
                            "checkout", "-q", "HEAD", "--", "."], check=True)
        include += ["-I", str(tree / inside)]
    lines = [line for line in LIST.read_text().split("\n")
             if line and not line.startswith("#")]

    def safe(line: str):
        try:
            return read(cache, include, line)
        except Exception as error:  # One bad file is no reason to have no gallery.
            return f"{type(error).__name__}: {error}"

    with ThreadPoolExecutor(8) as pool:
        found = list(pool.map(safe, lines))
    kept, why = [], collections.Counter()
    for line, result in zip(lines, found):
        if isinstance(result, str):
            why[re.sub(r"\d+", "n", result)] += 1
            print(f"- {line}: {result}")
        else:
            kept.append(result)
    stars = {}
    if OUT.exists():
        stars = {entry["repo"]: entry.get("stars", 0)
                 for entry in json.loads(OUT.read_text())["layouts"]}
    if len(sys.argv) > 3:
        stars |= {repo: entry["stars"]
                  for repo, entry in json.loads(Path(sys.argv[3]).read_text()).items()}
    for entry in kept:
        entry["stars"] = stars.get(entry["repo"], 0)
    kept.sort(key=lambda entry: (-entry["stars"], entry["by"].lower()))
    about = ("Layouts by the people named in them, each under its own licence. "
             "Written by scripts/build-layouts.py, do not edit.")
    used = {(entry["board"], entry["shape"]) for entry in kept}
    blocks = {f"{shape['board']}:{shape['shape']}": shape["block"]
              for shape in SHAPES if (shape["board"], shape["shape"]) in used}
    OUT.write_text(json.dumps({"about": about, "blocks": blocks, "layouts": kept},
                              ensure_ascii=False, separators=(",", ":")) + "\n")
    print(len(kept), "layouts,", OUT.stat().st_size // 1024, "KB;", dict(why))


if __name__ == "__main__":
    main()
