/*
 * Copyright 2026 Oleksandr Maslov
 *
 * SPDX-License-Identifier: MIT
 *
 * A simulated keyboard has no plug and no keys. This gives it both, over the two
 * serial ports of the board native_sim, and ZMK itself stays as it is.
 */

#define DT_DRV_COMPAT wafer_kscan_port

#include <stdlib.h>

#include <zephyr/device.h>
#include <zephyr/drivers/kscan.h>
#include <zephyr/drivers/uart.h>
#include <zephyr/kernel.h>

#include <zmk/endpoints_types.h>
#include <zmk/studio/rpc.h>

static const struct device *const keys_port = DEVICE_DT_GET(DT_INST_PHANDLE(0, keys));
static const struct device *const studio_port = DEVICE_DT_GET(DT_INST_PHANDLE(0, studio));

/* ---- Keys --------------------------------------------------------------------- */

static kscan_callback_t pressed;

static int configure(const struct device *dev, kscan_callback_t callback) {
    pressed = callback;
    return callback ? 0 : -EINVAL;
}

static int nothing(const struct device *dev) { return 0; }

static const struct kscan_driver_api api = {
    .config = configure,
    .enable_callback = nothing,
    .disable_callback = nothing,
};

DEVICE_DT_INST_DEFINE(0, NULL, NULL, NULL, NULL, POST_KERNEL, CONFIG_KSCAN_INIT_PRIORITY, &api);

static void take_line(const char *line) {
    char *rest;
    long row = strtol(line + 1, &rest, 10);
    long column = strtol(rest, NULL, 10);
    if (pressed && (line[0] == '+' || line[0] == '-')) {
        pressed(DEVICE_DT_INST_GET(0), row, column, line[0] == '+');
    }
}

/* ---- Studio -------------------------------------------------------------------- */

static void send_to_studio(struct ring_buf *tx, size_t written, bool is_done, void *user_data) {
    uint8_t *bytes;
    uint32_t count;
    while ((count = ring_buf_get_claim(tx, &bytes, tx->size)) > 0) {
        for (uint32_t i = 0; i < count; i++) {
            uart_poll_out(studio_port, bytes[i]);
        }
        ring_buf_get_finish(tx, count);
    }
}

/* Without USB and Bluetooth ZMK has nowhere to send to, and that is what we take. */
ZMK_RPC_TRANSPORT(simulator, ZMK_TRANSPORT_NONE, NULL, NULL, NULL, send_to_studio);

/* ---- Both ports ------------------------------------------------------------------ */

static void read_ports(void) {
    static char line[16];
    size_t length = 0;
    for (;;) {
        uint8_t byte;
        bool is_busy = false;
        while (uart_poll_in(keys_port, &byte) == 0) {
            is_busy = true;
            if (byte == '\n') {
                line[length] = 0;
                take_line(line);
                length = 0;
            } else if (length < sizeof(line) - 1) {
                line[length++] = byte;
            }
        }
        while (ring_buf_space_get(zmk_rpc_get_rx_buf()) > 0 &&
               uart_poll_in(studio_port, &byte) == 0) {
            is_busy = true;
            ring_buf_put(zmk_rpc_get_rx_buf(), &byte, 1);
            zmk_rpc_rx_notify();
        }
        k_sleep(is_busy ? K_USEC(100) : K_MSEC(1));
    }
}

K_THREAD_DEFINE(simulator_ports, 2048, read_ports, NULL, NULL, NULL, 9, 0, 0);
