// Modified by Oleksandr Maslov for Wafer Studio, 2026.
// Based on ZMK Studio, licensed under Apache-2.0.
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useRef, useState } from "react";
import type { RpcConnection } from "@zmkfirmware/zmk-studio-ts-client";
import { LockState } from "@zmkfirmware/zmk-studio-ts-client/core";
import type { Notification } from "@zmkfirmware/zmk-studio-ts-client/studio";
import type { RpcTransport } from "@zmkfirmware/zmk-studio-ts-client/transport/index";
import { valueAfter } from "../misc/async";
import { createConnection, type Custom } from "../rpc/connection";
import { call_rpc } from "../rpc/logging";

export interface Device {
  name: string;
  /** Stable per keyboard. Versions are filed under it. */
  serial: string;
  isDemo: boolean;
}

export interface Connection {
  conn: RpcConnection | null;
  device?: Device;
  locked: boolean;
  isConnecting: boolean;
  error?: string;
  connect: (transport: RpcTransport, isDemo?: boolean) => void;
  disconnect: () => void;
  onUnsavedChanged: (listener: (unsaved: boolean) => void) => () => void;
  /** What a subsystem says that ZMK itself does not have. */
  onCustom: (listener: (message: Uint8Array) => void) => () => void;
}

const LOCKED = LockState.ZMK_STUDIO_CORE_LOCK_STATE_LOCKED;
const UNLOCKED = LockState.ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED;

const hex = (bytes: Uint8Array | undefined) =>
  Array.from(bytes ?? [], (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );

export function useConnection(): Connection {
  const [conn, setConn] = useState<RpcConnection | null>(null);
  const [device, setDevice] = useState<Device>();
  const [lockState, setLockState] = useState<LockState>(LOCKED);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string>();
  const abort = useRef<AbortController>();
  const listeners = useRef(new Set<(unsaved: boolean) => void>());
  const customListeners = useRef(new Set<(message: Uint8Array) => void>());

  const handle = useCallback((notification: Notification & Custom) => {
    const lock = notification.core?.lockStateChanged;
    if (lock !== undefined) setLockState(lock);
    const unsaved = notification.keymap?.unsavedChangesStatusChanged;
    if (unsaved !== undefined) {
      listeners.current.forEach((listener) => listener(unsaved));
    }
    const { custom } = notification;
    if (custom) customListeners.current.forEach((listener) => listener(custom));
  }, []);

  const connect = useCallback(
    async (transport: RpcTransport, isDemo = false) => {
      const controller = new AbortController();
      abort.current = controller;
      setError(undefined);
      setIsConnecting(true);
      try {
        const next = createConnection(transport, {
          signal: controller.signal,
        });
        const details = await Promise.race([
          call_rpc(next, { core: { getDeviceInfo: true } })
            .then((response) => response.core?.getDeviceInfo)
            .catch(() => undefined),
          valueAfter(undefined, 1000),
        ]);
        if (!details) {
          setError(
            "The keyboard doesn't answer. Unplug it, plug it in again and retry.",
          );
          return;
        }

        const gone = () => {
          setConn(null);
          setDevice(undefined);
          setLockState(LOCKED);
        };
        void listen(next.notification_readable, controller.signal, handle).then(
          gone,
          gone,
        );

        const lock = await call_rpc(next, { core: { getLockState: true } });
        setLockState(lock.core?.getLockState ?? LOCKED);
        setDevice({
          name: details.name,
          serial: hex(details.serialNumber) || details.name,
          isDemo,
        });
        setConn(next);
      } catch (cause) {
        setError(
          cause instanceof Error && cause.message
            ? cause.message
            : "The connection could not be opened. Check the cable and retry.",
        );
      } finally {
        setIsConnecting(false);
      }
    },
    [handle],
  );

  const disconnect = useCallback(() => {
    void (async () => {
      try {
        await conn?.request_writable.close();
      } catch {
        // Already closed by the other side.
      }
      abort.current?.abort("User disconnected");
      setConn(null);
      setDevice(undefined);
      setLockState(LOCKED);
    })();
  }, [conn]);

  const onUnsavedChanged = useCallback(
    (listener: (unsaved: boolean) => void) => {
      listeners.current.add(listener);
      return () => {
        listeners.current.delete(listener);
      };
    },
    [],
  );

  const onCustom = useCallback((listener: (message: Uint8Array) => void) => {
    customListeners.current.add(listener);
    return () => {
      customListeners.current.delete(listener);
    };
  }, []);

  return {
    conn,
    device,
    locked: conn !== null && lockState !== UNLOCKED,
    isConnecting,
    error,
    connect: (transport, isDemo) => void connect(transport, isDemo),
    disconnect,
    onCustom,
    onUnsavedChanged,
  };
}

async function listen(
  stream: ReadableStream<Notification>,
  signal: AbortSignal,
  handle: (notification: Notification) => void,
) {
  const reader = stream.getReader();
  const stop = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener("abort", stop, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || signal.aborted) return;
      if (value) handle(value);
    }
  } finally {
    signal.removeEventListener("abort", stop);
    reader.releaseLock();
  }
}
