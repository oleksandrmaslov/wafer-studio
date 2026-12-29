/*
 * Copyright (c) 2026 The ZMK Contributors
 *
 * SPDX-License-Identifier: MIT
 *
 * From cormoran's fork of ZMK, shortened. See include/zmk/studio/custom.h.
 */

#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
LOG_MODULE_DECLARE(zmk, CONFIG_ZMK_LOG_LEVEL);

#include <string.h>
#include <pb_encode.h>
#include <zmk/studio/core.h>
#include <zmk/studio/custom.h>
#include <zmk/studio/rpc.h>

ZMK_RPC_SUBSYSTEM(custom)

#define CUSTOM_RESPONSE(type, ...) ZMK_RPC_RESPONSE(custom, type, __VA_ARGS__)

ZMK_EVENT_IMPL(zmk_studio_custom_notification);

bool zmk_rpc_custom_subsystem_encode_response_payload(pb_ostream_t *stream,
                                                      const pb_field_t *payload_field,
                                                      const pb_msgdesc_t *custom_response_msgdesc,
                                                      void const *custom_response) {
    size_t size;
    return pb_encode_tag_for_field(stream, payload_field) &&
           pb_get_encoded_size(&size, custom_response_msgdesc, custom_response) &&
           pb_encode_varint(stream, size) &&
           pb_encode(stream, custom_response_msgdesc, custom_response);
}

static bool encode_ui_urls(pb_ostream_t *stream, const pb_field_t *field, void *const *arg) {
    const struct zmk_rpc_custom_subsystem_meta *meta = *arg;
    for (size_t i = 0; i < meta->ui_urls_count; i++) {
        if (!pb_encode_tag_for_field(stream, field) ||
            !pb_encode_string(stream, meta->ui_urls[i], strlen(meta->ui_urls[i]))) {
            return false;
        }
    }
    return true;
}

static bool encode_subsystems(pb_ostream_t *stream, const pb_field_t *field, void *const *arg) {
    uint32_t index = 0;
    STRUCT_SECTION_FOREACH(zmk_rpc_custom_subsystem, sub) {
        zmk_custom_CustomSubsystemInfo info = zmk_custom_CustomSubsystemInfo_init_zero;
        info.index = index++;
        strncpy(info.identifier, sub->identifier, sizeof(info.identifier) - 1);
        info.ui_url.funcs.encode = encode_ui_urls;
        info.ui_url.arg = sub->meta;
        if (!pb_encode_tag_for_field(stream, field) ||
            !pb_encode_submessage(stream, &zmk_custom_CustomSubsystemInfo_msg, &info)) {
            return false;
        }
    }
    return true;
}

static zmk_studio_Response list_custom_subsystems(const zmk_studio_Request *req) {
    zmk_custom_ListCustomSubsystemResponse result =
        zmk_custom_ListCustomSubsystemResponse_init_zero;
    result.subsystems.funcs.encode = encode_subsystems;
    return CUSTOM_RESPONSE(list_custom_subsystems, result);
}

static zmk_studio_Response call(const zmk_studio_Request *req) {
    const zmk_custom_CallRequest *request = &req->subsystem.custom.request_type.call;
    size_t count;
    STRUCT_SECTION_COUNT(zmk_rpc_custom_subsystem, &count);
    if (request->subsystem_index >= count) {
        return ZMK_RPC_RESPONSE(meta, simple_error, zmk_meta_ErrorConditions_RPC_NOT_FOUND);
    }

    struct zmk_rpc_custom_subsystem *sub;
    STRUCT_SECTION_GET(zmk_rpc_custom_subsystem, request->subsystem_index, &sub);
    if (sub->meta->security == ZMK_STUDIO_RPC_HANDLER_SECURED &&
        zmk_studio_core_get_lock_state() != ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED) {
        return ZMK_RPC_RESPONSE(meta, simple_error, zmk_meta_ErrorConditions_UNLOCK_REQUIRED);
    }

    zmk_custom_CallResponse response = zmk_custom_CallResponse_init_zero;
    response.subsystem_index = request->subsystem_index;
    if (!sub->handler(request, &response.payload)) {
        return ZMK_RPC_RESPONSE(meta, simple_error, zmk_meta_ErrorConditions_GENERIC);
    }
    return CUSTOM_RESPONSE(call, response);
}

ZMK_RPC_SUBSYSTEM_HANDLER(custom, list_custom_subsystems, ZMK_STUDIO_RPC_HANDLER_UNSECURED);
ZMK_RPC_SUBSYSTEM_HANDLER(custom, call, ZMK_STUDIO_RPC_HANDLER_UNSECURED);

static int custom_event_mapper(const zmk_event_t *eh, zmk_studio_Notification *n) {
    const struct zmk_studio_custom_notification *ev = as_zmk_studio_custom_notification(eh);
    if (!ev) {
        return -ENOTSUP;
    }
    zmk_custom_CustomNotification data = zmk_custom_CustomNotification_init_zero;
    data.subsystem_index = ev->subsystem_index;
    data.payload = ev->encode_payload;
    *n = ZMK_RPC_NOTIFICATION(custom, custom_notification, data);
    return 0;
}

ZMK_RPC_EVENT_MAPPER(custom, custom_event_mapper, zmk_studio_custom_notification);
