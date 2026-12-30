#!/bin/sh
# Copyright 2026 Oleksandr Maslov
# SPDX-License-Identifier: MIT
#
# Builds a keyboard that runs on this computer.
#
#   build.sh FOLDER OUT CONFIG            with official ZMK
#   build.sh FOLDER OUT CONFIG module     with the module of this repository
#
# FOLDER is the one from setup.sh, CONFIG has a native_sim.keymap and a .conf. The
# keyboard is OUT/zephyr/zmk.exe then.
set -eu

# The messages with the envelope that the module needs, see ../README.md.
ENVELOPE=89b81d2e587fce807b668dff2a6967a40beef421

folder=$(cd "$1" && pwd)
mkdir -p "$2"
out=$(cd "$2" && pwd)
config=$(cd "$3" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
modules=$here

cd "$folder"
use_messages() { # commit, whose
  at=modules/msgs/zmk-studio-messages
  git -C "$at" cat-file -e "$1^{commit}" 2>/dev/null ||
    git -C "$at" fetch --quiet "https://github.com/$2/zmk-studio-messages" "$1"
  git -C "$at" checkout --quiet "$1"
}
if [ "${4:-}" = module ]; then
  modules="$(cd "$here/../.." && pwd);$here"
  use_messages "$ENVELOPE" cormoran
else
  use_messages "$(sed -n '/name: zmk-studio-messages/,/revision:/s/.*revision: //p' app/west.yml)" zmkfirmware
fi

export ZEPHYR_TOOLCHAIN_VARIANT=host
if ! west build -s app -d "$out" -b native_sim//zmk_test_mock -p -- \
  -DZMK_CONFIG="$config" \
  -DDTS_EXTRA_CPPFLAGS=-DZMK_BEHAVIORS_KEEP_ALL \
  "-DZMK_EXTRA_MODULES=$modules" >"$out.log" 2>&1; then
  tail -n 60 "$out.log"
  exit 1
fi
echo "$out/zephyr/zmk.exe"
