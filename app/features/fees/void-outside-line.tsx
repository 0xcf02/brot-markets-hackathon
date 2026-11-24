/**
 * Purpose: the fee page's line on the void's outside causes (P-1, QUESTION-FORMATS-SPEC 1.0.2 section 7.10), read in the
 *          browser from the config: today's sentence while the Pyth-failure switch is off, the founder's while it is on
 *          [FD 2026-11-24] (./void-outside.ts chooses); the rest of the fee page is drawn on the server.
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 */
"use client";

import type { GlobalConfig } from "@brot/sdk/read";

import { useConfig } from "../usdc/use-config";
import { voidOutsideText } from "./void-outside";

export function VoidOutsideLine() {
  return <VoidOutsideLineView config={useConfig()} />;
}

/** The list item itself (a test renders it with the switch both ways). */
export function VoidOutsideLineView({ config }: { config: GlobalConfig | null }) {
  return <li data-testid="void-outside">{voidOutsideText(config)}</li>;
}
