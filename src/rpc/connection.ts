// Modified by Oleksandr Maslov for Wafer Studio, 2026.
// Based on zmk-studio-ts-client, licensed under MIT, The ZMK Contributors.
// SPDX-License-Identifier: Apache-2.0

import {
  Request,
  Response,
  type Notification,
  type RequestResponse,
  type RpcConnection,
} from "@zmkfirmware/zmk-studio-ts-client";
import {
  get_decoder,
  get_encoder,
} from "@zmkfirmware/zmk-studio-ts-client/framing";
import type { RpcTransport } from "@zmkfirmware/zmk-studio-ts-client/transport/index";
import { Message, pack } from "./wire";

/*
 * The connection of the official client, with one more thing in it: messages of
 * subsystems that ZMK does not have. They stand in field 100, where the firmware
 * of others already looks for them, and a firmware without them says that it does
 * not know this question. Everything official goes through as it always did.
 */

const CUSTOM = 100;

/** The bytes of a zmk.custom.Request, Response or Notification. */
export interface Custom {
  custom?: Uint8Array;
}

/** The outer message has the answer in 1 and the notification in 2. */
function customIn(bytes: Uint8Array): Uint8Array | undefined {
  const message = new Message(bytes);
  return (message.message(1) ?? message.message(2))?.bytes(CUSTOM);
}

export function createConnection(
  transport: RpcTransport,
  { signal }: { signal: AbortSignal },
): RpcConnection {
  const { writable, readable } = new TransformStream<
    Request & Custom,
    Uint8Array
  >({
    transform({ custom, ...request }, controller) {
      const official = Request.encode(request).finish();
      controller.enqueue(
        custom
          ? new Uint8Array([...official, ...pack([[CUSTOM, custom]])])
          : official,
      );
    },
  });
  void readable
    .pipeThrough(new TransformStream(get_encoder()), { signal })
    .pipeTo(transport.writable, { signal })
    .catch((reason: unknown) => reason)
    .then(async (reason) => {
      await readable.cancel().catch(() => undefined);
      transport.abortController.abort(reason);
    });

  const [answers, notices] = transport.readable
    .pipeThrough(new TransformStream(get_decoder()), { signal })
    .pipeThrough(
      new TransformStream<Uint8Array, Response & Custom>({
        transform(bytes, controller) {
          controller.enqueue({
            ...Response.decode(bytes),
            custom: customIn(bytes),
          });
        },
      }),
      { signal },
    )
    .tee();

  return {
    label: transport.label,
    request_writable: writable,
    request_response_readable: answers.pipeThrough(
      new TransformStream<Response & Custom, RequestResponse & Custom>({
        transform({ requestResponse, custom }, controller) {
          if (requestResponse)
            controller.enqueue({ ...requestResponse, custom });
        },
      }),
      { signal },
    ),
    notification_readable: notices.pipeThrough(
      new TransformStream<Response & Custom, Notification & Custom>({
        transform({ notification, custom }, controller) {
          if (notification) controller.enqueue({ ...notification, custom });
        },
      }),
      { signal },
    ),
    current_request: 0,
  };
}
