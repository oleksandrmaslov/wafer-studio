// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioModel } from "../useStudio";
import type { RunTool } from "./contract";
import { connectLocal, connectRelay, makeSecret, type LinkState } from "./link";
import { offerTools } from "./webmcp";

const SLOT = "wafer.links";
/** Where the owner of this Studio runs `assistants/relay`. Empty: nowhere. */
const RELAY = (import.meta.env.VITE_WAFER_RELAY as string | undefined) ?? "";

interface Stored {
  local: boolean;
  /** The secret part of the address, made here and only known here. */
  secret?: string;
}

function readStored(): Stored {
  try {
    return JSON.parse(localStorage.getItem(SLOT) ?? "") as Stored;
  } catch {
    return { local: false };
  }
}

/**
 * Lets chats outside reach this keyboard: apps on this computer, chats on the
 * web through a relay, and agents inside the browser. The first two only while
 * the person has switched them on.
 */
export function useLinks(studio: StudioModel, run: RunTool) {
  const [stored, setStored] = useState(readStored);
  const [local, setLocal] = useState<LinkState>();
  const [web, setWeb] = useState<LinkState>();
  const latest = useRef({ studio, run });
  latest.current = { studio, run };

  const keep = useCallback((next: Stored) => {
    setStored(next);
    try {
      localStorage.setItem(SLOT, JSON.stringify(next));
    } catch {
      // Then it is off again the next time.
    }
  }, []);

  const { isReady } = studio;
  const name = studio.connection.device?.name ?? "Keyboard";
  const options = useCallback(
    () => ({
      run: ((tool, input, signal) =>
        latest.current.run(tool, input, signal)) as RunTool,
      hello: () => ({
        keyboard: latest.current.studio.connection.device?.name ?? "Keyboard",
      }),
    }),
    [],
  );

  useEffect(() => {
    if (!isReady || !stored.local) {
      setLocal(undefined);
      return undefined;
    }
    return connectLocal({ ...options(), onState: setLocal });
    // Another keyboard says hello again.
  }, [isReady, name, options, stored.local]);

  useEffect(() => {
    if (!isReady || !stored.secret || !RELAY) {
      setWeb(undefined);
      return undefined;
    }
    return connectRelay({
      ...options(),
      url: RELAY,
      secret: stored.secret,
      onState: setWeb,
    });
  }, [isReady, name, options, stored.secret]);

  useEffect(
    () => (isReady ? offerTools(options().run) : undefined),
    [isReady, options],
  );

  return {
    isLocalOn: stored.local,
    local,
    setLocalOn: (on: boolean) => keep({ ...stored, local: on }),
    canWeb: Boolean(RELAY),
    web,
    webAddress: stored.secret
      ? `${RELAY.replace(/\/$/, "")}/s/${stored.secret}/mcp`
      : undefined,
    setWebOn: (on: boolean) =>
      keep({ ...stored, secret: on ? makeSecret() : undefined }),
  };
}

export type Links = ReturnType<typeof useLinks>;
