/*
 * Copyright 2026 Oleksandr Maslov
 *
 * SPDX-License-Identifier: MIT
 */

#include <string.h>

#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
LOG_MODULE_DECLARE(zmk, CONFIG_ZMK_LOG_LEVEL);

#include <pb_decode.h>
#include <pb_encode.h>
#include <proto/wafer/dts.pb.h>

#include <zmk/event_manager.h>
#include <zmk/events/layer_state_changed.h>
#include <zmk/keymap.h>
#include <zmk/studio/core.h>
#include <zmk/studio/custom.h>
#include <zmk/workqueue.h>

struct wafer_document {
    wafer_dts_Kind kind;
    wafer_dts_Packing packing;
    const char *name;
    const uint8_t *data;
    uint32_t size;
    uint32_t crc32;
};

/* Written by scripts/pack.py: WAFER_DOCUMENTS, and the bytes behind it. */
#include "wafer_documents.h"

static const struct wafer_document documents[] = {WAFER_DOCUMENTS};

BUILD_ASSERT(ARRAY_SIZE(documents) <= ARRAY_SIZE(((wafer_dts_About *)0)->documents),
             "More documents than an answer has room for");

#define VERSION 1

/* What is in the .keymap is for people who can press a key on the keyboard. */
static struct zmk_rpc_custom_subsystem_meta meta = {
    .security = ZMK_STUDIO_RPC_HANDLER_SECURED,
};

ZMK_RPC_CUSTOM_SUBSYSTEM(wafer__dts, &meta, handle_request)

static wafer_dts_Response response;
static bool is_watching;

static bool encode_response(pb_ostream_t *stream, const pb_field_t *field, void *const *arg) {
    return zmk_rpc_custom_subsystem_encode_response_payload(stream, field, wafer_dts_Response_fields,
                                                            &response);
}

static wafer_dts_Layers read_layers(void) {
    return (wafer_dts_Layers){
        .on = zmk_keymap_layer_state() | BIT(zmk_keymap_layer_default()),
        .top = zmk_keymap_layer_index_to_id(zmk_keymap_highest_layer_active()),
    };
}

static void say_about(void) {
    response.which_response_type = wafer_dts_Response_about_tag;
    wafer_dts_About *about = &response.response_type.about;
    about->version = VERSION;
    about->piece_size = CONFIG_ZMK_WAFER_PROTOCOL_PIECE_SIZE;
    about->can_watch = true;
    about->documents_count = ARRAY_SIZE(documents);
    for (int i = 0; i < ARRAY_SIZE(documents); i++) {
        about->documents[i] = (wafer_dts_Document){
            .kind = documents[i].kind,
            .packing = documents[i].packing,
            .size = documents[i].size,
            .crc32 = documents[i].crc32,
        };
        strncpy(about->documents[i].name, documents[i].name,
                sizeof(about->documents[i].name) - 1);
    }
}

static void say_problem(wafer_dts_Problem_Code code) {
    response.which_response_type = wafer_dts_Response_problem_tag;
    response.response_type.problem.code = code;
}

static void read_piece(const wafer_dts_Read *request) {
    if (request->document >= ARRAY_SIZE(documents) ||
        request->from >= documents[request->document].size) {
        say_problem(wafer_dts_Problem_Code_NOT_THERE);
        return;
    }
    const struct wafer_document *document = &documents[request->document];
    response.which_response_type = wafer_dts_Response_piece_tag;
    wafer_dts_Piece *piece = &response.response_type.piece;
    piece->document = request->document;
    piece->from = request->from;
    piece->data.size = MIN(document->size - request->from, sizeof(piece->data.bytes));
    memcpy(piece->data.bytes, &document->data[request->from], piece->data.size);
}

static bool handle_request(const zmk_custom_CallRequest *raw, pb_callback_t *encode) {
    wafer_dts_Request request = wafer_dts_Request_init_zero;
    pb_istream_t stream = pb_istream_from_buffer(raw->payload.bytes, raw->payload.size);
    if (!pb_decode(&stream, wafer_dts_Request_fields, &request)) {
        return false;
    }

    response = (wafer_dts_Response)wafer_dts_Response_init_zero;
    encode->funcs.encode = encode_response;

    switch (request.which_request_type) {
    case wafer_dts_Request_hello_tag:
        say_about();
        break;
    case wafer_dts_Request_read_tag:
        read_piece(&request.request_type.read);
        break;
    case wafer_dts_Request_watch_tag:
        is_watching = request.request_type.watch.layers;
        response.which_response_type = wafer_dts_Response_layers_tag;
        response.response_type.layers = read_layers();
        break;
    default:
        /* From a newer app. It asks for less then. */
        say_problem(wafer_dts_Problem_Code_UNKNOWN_REQUEST);
        break;
    }
    return true;
}

/* ---- Which layer is on ------------------------------------------------------ */

static bool encode_layers(pb_ostream_t *stream, const pb_field_t *field, void *const *arg) {
    wafer_dts_Notification notification = wafer_dts_Notification_init_zero;
    notification.which_notification_type = wafer_dts_Notification_layers_tag;
    notification.notification_type.layers = read_layers();
    return zmk_rpc_custom_subsystem_encode_response_payload(
        stream, field, wafer_dts_Notification_fields, &notification);
}

static void tell_layers(struct k_work *work) {
    if (zmk_studio_core_get_lock_state() != ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED) {
        is_watching = false;
        return;
    }
    uint8_t index = 0;
    STRUCT_SECTION_FOREACH(zmk_rpc_custom_subsystem, sub) {
        if (sub == &zmk_rpc_custom_subsystem_wafer__dts) {
            raise_zmk_studio_custom_notification((struct zmk_studio_custom_notification){
                .subsystem_index = index,
                .encode_payload.funcs.encode = encode_layers,
            });
            return;
        }
        index++;
    }
}

static K_WORK_DEFINE(tell_layers_work, tell_layers);

static int layers_listener(const zmk_event_t *eh) {
    /* Never here: this runs between a key press and what it sends. */
    if (is_watching) {
        k_work_submit_to_queue(zmk_workqueue_lowprio_work_q(), &tell_layers_work);
    }
    return ZMK_EV_EVENT_BUBBLE;
}

ZMK_LISTENER(wafer_dts, layers_listener);
ZMK_SUBSCRIPTION(wafer_dts, zmk_layer_state_changed);
