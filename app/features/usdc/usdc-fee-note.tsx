/**
 * Purpose: the fee page's line on USDC campaigns (Sprint 37b): the same percentages, every amount of such a campaign in
 *          USDC and only its rents and network fee in SOL. Read in the browser from the config, and shown only while
 *          the USDC switch is on; the rest of the fee page is drawn on the server, in SOL.
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC, switched off)
 */
"use client";

import type { GlobalConfig } from "@brot/sdk/read";

import { FEES_USDC } from "./copy-usdc";
import { usdcOn } from "./switches";
import { useConfig } from "./use-config";

export function UsdcFeeNote() {
  return <UsdcFeeNoteView config={useConfig()} />;
}

/** The line itself, nothing while the USDC switch is off (a test renders it with the switch both ways). */
export function UsdcFeeNoteView({ config }: { config: GlobalConfig | null }) {
  if (!usdcOn(config)) return null;
  return (
    <p className="m-0 text-sm" data-testid="usdc-fee-note">
      {FEES_USDC}
    </p>
  );
}
