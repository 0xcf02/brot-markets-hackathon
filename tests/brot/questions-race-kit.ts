/**
 * Purpose: what the LiteSVM tests of F8 "a race" on Pyth prices share (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.8; Sprint 51):
 *          a race on BTC and SOL opened by a wallet (absolute or percent targets), the targets that touch, and `cake_resolve`.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { expect } from "bun:test";

import { cakeResolveIx, minuteOf } from "./questions-cake-flow";
import { installLive, raceAsk, type Feed } from "./questions-new-kit";
import { ask, E8, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import { send, type Sent } from "./setup";

export const FORMATS = (1 << 2) | (1 << PotFormat.Race);
export const FEEDS: Feed[] = ["BTC", "SOL"];
/** BTC to US$100,000 and SOL to US$140: neither is near its live price (US$85,212 and US$119.2). */
export const TARGETS = [100_000n * E8, 140n * E8];
export const BTC_HIT = 100_001n * E8;
export const SOL_HIT = 141n * E8;

export async function opened(o: { usdc?: boolean; percent?: boolean; targets?: bigint[]; down?: boolean[] } = {}) {
  const w = await potWorld({ formats: FORMATS });
  const live = await installLive(w, FEEDS);
  const a = raceAsk(ask(w).deadlineAt, {
    feeds: FEEDS,
    targets: o.targets ?? (o.percent ? [1_000n, 1_000n] : TARGETS),
    percent: o.percent,
    down: o.down,
    usdc: o.usdc,
  });
  const at = await openPot(w, a, "paid", o.percent ? {} : { extra: live });
  const pot = readPot(w, at.pot);
  return { w, at, live, opens: minuteOf(pot.opens_at as bigint), deadline: pot.deadline_at as bigint };
}
export type Opened = Awaited<ReturnType<typeof opened>>;

/** The transaction ran short of accounts (a ProgramError, not a custom code). */
export const expectKeys = (sent: Sent) => expect(!sent.ok && sent.error.includes("NotEnoughAccountKeys")).toBe(true);

export const resolveNow = ({ w, at }: Opened) => send(w, [cakeResolveIx(at.cake, at.pot)]);
