/**
 * Purpose: the program's config as a browser page reads it through the site's RPC (Sprint 37b), for the screens that
 *          show only with a V1 switch on (the fee page's USDC line, the co-creator's page); `null` until read.
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC and the co-creator opening, switched off)
 */
import { useEffect, useState } from "react";
import { configAddress, decodeGlobalConfig, fetchRaw, type GlobalConfig } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";

/** The config as the browser reads it, `null` until read or when it cannot be. */
export function useConfig(): GlobalConfig | null {
  const [config, setConfig] = useState<GlobalConfig | null>(null);
  useEffect(() => {
    let live = true;
    configAddress()
      .then((at) => fetchRaw(rpc, at))
      .then(
        (raw) => live && setConfig(raw ? decodeGlobalConfig(raw) : null),
        () => live && setConfig(null),
      );
    return () => {
      live = false;
    };
  }, []);
  return config;
}
