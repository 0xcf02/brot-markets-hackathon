/**
 * Purpose: what the budget tables share (fix round, item 5): the race joins of `RUNS` worlds, the bump search's tries of a feed, the
 *          nine-feed F10 and the printing of a figure.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import { getProgramDerivedAddress } from "@solana/kit";
import { describe, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { FEEDS } from "./questions-cake-kit";
import {
  clockAt,
  type Feed,
  installLive,
  openRaceOf,
  raceAsk,
  resolveAtClose,
  TARGET,
  touch,
} from "./questions-new-kit";
import { potContestIx, potJoinIx, potRereadIx } from "./questions-pot-flow";
import { ask, E8, FIXTURE, openPot, PotFormat, potOpenIx, potWorld, readPot } from "./questions-pot-kit";
import { expectOk, fundedWallet, send, setTime } from "./setup";
import { size } from "./tx-size-kit";
import { USD, usdcBaker } from "./usdc-support";

export const RUNS = Number(process.env.BROT_CU_RUNS ?? 24);
/** The nine feeds the devnet build lets a Cake name (`feeds/index.rs` RECORDABLE): BONK and WIF are on its list and refused. */
export const ALL = (Object.keys(FEEDS) as Feed[]).filter((f) => f !== "BONK" && f !== "WIF");
export const ascending = (fs: readonly Feed[]) => [...fs].sort((a, b) => (FEEDS[a].id < FEEDS[b].id ? -1 : 1));
export const span = (xs: number[]) => `${Math.min(...xs)} / ${Math.max(...xs)}`;
export const out = (...cells: (string | number)[]) => console.log(`BUDGET | ${cells.join(" | ")}`);

/** The bump search's tries for a feed's sponsored account (`sponsored_account`: 256 minus the bump). */
export async function tries(feed: Feed) {
  const id = Uint8Array.from(Buffer.from(FEEDS[feed].id, "hex"));
  const [, bump] = await getProgramDerivedAddress({
    programAddress: P.PYTH_PUSH_ORACLE_ID,
    seeds: [new Uint8Array([0, 0]), id],
  });
  return 256 - bump;
}

/** Joins of a race on `feeds`: the first and a later one by one baker, `RUNS` worlds. */
export async function joins(feeds: readonly Feed[], usdc: boolean) {
  const first: number[] = [];
  const later: number[] = [];
  let bytes = 0;
  for (let i = 0; i < RUNS; i++) {
    const r = await openRaceOf(feeds, { usdc });
    expectOk(r.at.sent);
    await installLive(r.w, feeds);
    const baker = usdc ? await usdcBaker(r.w) : await fundedWallet(r.w, 1_000n);
    const stake = usdc ? 10n * USD : P.SOL;
    const ix = await potJoinIx(r.w, baker, r.at, 1, stake, { live: r.live });
    bytes = await size([ix], baker);
    const one = await send(r.w, [ix]);
    const two = await send(r.w, [await potJoinIx(r.w, baker, r.at, 1, stake, { live: r.live })]);
    if (!one.ok || !two.ok) throw new Error(`a race join was refused: ${one.ok ? two.ok || two.error : one.error}`);
    first.push(Number(one.computeUnits));
    later.push(Number(two.computeUnits));
  }
  return { first, later, bytes };
}

/** F10 on nine price subjects (baselines and measures take no price account at the opening). */
export async function tenPrices(usdc: boolean) {
  const w = await potWorld({ formats: (1 << 2) | (1 << PotFormat.HowMany) });
  const a = ask(w, {
    feeds: ascending(ALL),
    usdc,
    format: PotFormat.HowMany,
    answerCount: 4,
    values: [1n, 4n, 8n, 0n, 0n, 0n, 0n, 0n],
  });
  return { w, a };
}

/** `pot_open` of a race on `feeds` (paid path, absolute targets: one sponsored account read a subject at birth), `RUNS` worlds. */
export async function raceOpenings(feeds: readonly Feed[], usdc: boolean) {
  const cu: number[] = [];
  let bytes = 0;
  for (let i = 0; i < RUNS; i++) {
    const w = await potWorld({ formats: (1 << 2) | (1 << PotFormat.Race) });
    const live = await installLive(w, feeds);
    const targets = feeds.map((f) => TARGET[f]);
    const a = raceAsk(ask(w).deadlineAt, { feeds, targets, usdc });
    const ix = await potOpenIx(w, a, "paid", { extra: live });
    bytes = await size([ix], w.creator);
    const sent = await send(w, [ix]);
    if (!sent.ok) throw new Error(sent.error);
    cu.push(Number(sent.computeUnits));
  }
  return { cu, bytes };
}
