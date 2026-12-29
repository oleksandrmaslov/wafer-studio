#!/bin/sh
# Copyright 2026 Oleksandr Maslov
# SPDX-License-Identifier: MIT
#
# Gets ZMK and all it needs into a folder, to build simulated keyboards there.
#
#   setup.sh FOLDER
#
# Needs Linux with git, cmake, ninja, dtc, gcc-multilib and Python.
set -eu

# Tested against this one. A newer ZMK is a change of its own.
ZMK=603bc3c75759ae59ead26d7e772f91157833a2e8

folder=$1
if [ ! -d "$folder/.git" ]; then
  git clone --quiet --filter=blob:none --no-checkout \
    https://github.com/zmkfirmware/zmk "$folder"
fi
cd "$folder"
git checkout --quiet "$ZMK"
[ -d .west ] || west init -l app
# Without the parts for real chips, which are most of it.
west config manifest.project-filter -- "-.*,+zephyr,+lvgl,+nanopb,+zmk-studio-messages"
west --quiet update --narrow --fetch-opt=--filter=blob:none
python3 -m pip install --quiet -r zephyr/scripts/requirements-base.txt grpcio-tools
