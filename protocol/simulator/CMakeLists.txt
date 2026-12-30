# Copyright 2026 Oleksandr Maslov
# SPDX-License-Identifier: MIT

target_sources_ifdef(CONFIG_WAFER_SIMULATOR app PRIVATE src/simulator.c)
