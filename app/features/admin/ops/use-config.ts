/**
 * Purpose: the program's config as the chain holds it now, read in the browser through the site's RPC by the SDK
 *          (Sprint 33): every act the v5 pages prepare starts from it (who signs, the switches, the roles, the
 *          limits), never from a copy a server kept. Reads once on mount and on `reload`; a failed read is said.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
"use client";

import { useCallback, useEffect, useState } from "react";
import { configAddress, decodeGlobalConfig, fetchRaw, type GlobalConfig } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";

export type ConfigRead =
  { state: "reading" } | { state: "ok"; config: GlobalConfig } | { state: "failed"; why: string };

export async function readConfig(): Promise<GlobalConfig> {
  const raw = await fetchRaw(rpc, await configAddress());
  if (!raw) throw new Error("The program's config does not exist on this cluster");
  return decodeGlobalConfig(raw);
}

export function useConfig() {
  const [read, setRead] = useState<ConfigRead>({ state: "reading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    readConfig().then(
      (config) => live && setRead({ state: "ok", config }),
      (e: unknown) =>
        live && setRead({ state: "failed", why: e instanceof Error ? e.message : "The cluster did not answer" }),
    );
    return () => {
      live = false;
    };
  }, [round]);
  const reload = useCallback(() => (setRead({ state: "reading" }), setRound((n) => n + 1)), []);
  return { read, reload };
}
