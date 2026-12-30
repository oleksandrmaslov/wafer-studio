/*
 * Copyright (c) 2026 The ZMK Contributors
 *
 * SPDX-License-Identifier: MIT
 *
 * Custom Studio subsystems, for a ZMK that has none.
 *
 * The messages and this interface are from cormoran's fork of ZMK
 * (https://github.com/cormoran/zmk, main+custom-studio-protocol), shortened. A
 * module that is written for it compiles against this one too, as long as it
 * needs nothing else from that fork.
 */

#pragma once

#include <zephyr/types.h>
#include <proto/zmk/custom.pb.h>
#include <zmk/event_manager.h>
#include <zmk/studio/rpc.h>

struct zmk_studio_custom_notification {
    uint8_t subsystem_index;
    // Runs before raise_zmk_studio_custom_notification() returns.
    pb_callback_t encode_payload;
};

ZMK_EVENT_DECLARE(zmk_studio_custom_notification);

/**
 * Handles one CallRequest. The answer is encoded after this has returned, and
 * more than once, so it must not point to anything on the stack.
 */
typedef bool(custom_subsystem_handler)(const zmk_custom_CallRequest *request,
                                       pb_callback_t *encode_response);

struct zmk_rpc_custom_subsystem_meta {
    char **ui_urls;
    size_t ui_urls_count;
    enum zmk_studio_rpc_handler_security security;
};

struct zmk_rpc_custom_subsystem {
    char *identifier;
    struct zmk_rpc_custom_subsystem_meta *meta;
    custom_subsystem_handler *handler;
};

#define ZMK_RPC_CUSTOM_SUBSYSTEM(_identifier, _meta, _handler)                                     \
    BUILD_ASSERT(sizeof(#_identifier) < CONFIG_ZMK_STUDIO_RPC_CUSTOM_SUBSYSTEM_IDENTIFIER_MAX_LEN, \
                 "Identifier too long: " #_identifier);                                            \
    static bool _handler(const zmk_custom_CallRequest *req, pb_callback_t *res);                   \
    STRUCT_SECTION_ITERABLE(zmk_rpc_custom_subsystem, zmk_rpc_custom_subsystem_##_identifier) = {  \
        .identifier = #_identifier,                                                                \
        .meta = _meta,                                                                             \
        .handler = _handler,                                                                       \
    };

#define ZMK_RPC_CUSTOM_SUBSYSTEM_UI_URLS(...)                                                      \
    .ui_urls = (char *[]){__VA_ARGS__},                                                            \
    .ui_urls_count =                                                                               \
        COND_CODE_1(IS_EMPTY(__VA_ARGS__), (0), (UTIL_INC(NUM_VA_ARGS_LESS_1(__VA_ARGS__))))

/** Puts a message into the payload of an answer or a notification. */
bool zmk_rpc_custom_subsystem_encode_response_payload(pb_ostream_t *stream,
                                                      const pb_field_t *payload_field,
                                                      const pb_msgdesc_t *custom_response_msgdesc,
                                                      void const *custom_response);
