/**
 * Purpose: the Victory Screen's chain read (features/victory/read.ts) on a whole cycle run through the program in
 *          LiteSVM behind the recording RPC: a campaign resolved NO, a YES baker who lost, two NO bakers who won (one
 *          with two joins). What the read says went in equals the wallet's own `EntryAdded` events (putBy, the page's
 *          My entries), and what came back equals its `EntrySettled` (receivedBy); the loser has no win, a wallet that
 *          never entered is not "touched". Then the campaign's first baker winning with two joins, both marked
 *          `is_first` by the program: both are counted.
 *          Filter: `bun test tests/ -t "victory read"`.
 * Version: 0.1.1
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc } from "@solana/kit";
import { Side } from "@brot/sdk/read";

import { readWalletHistory } from "../../app/features/my-entries/history";
import { putBy, receivedBy } from "../../app/features/my-entries/received";
import { isWin } from "../../app/features/victory/model";
import { forgetReads, readEntryWin } from "../../app/features/victory/read";
import { openingWorld } from "../brot/opening";
import { runCycle, SOL, type Cycle } from "./cycle-run";

let run: Cycle | null = null;
afterEach(() => {
  run?.chain.close();
  forgetReads();
});

describe("victory read", () => {
  test("what went in and what came back, from the Entry's history, equal the wallet's events", async () => {
    const w = await openingWorld();
    run = await runCycle(
      w,
      ([ana, bruno, carla]) => [
        { who: ana, side: Side.Yes, amount: SOL / 2n },
        { who: bruno, side: Side.No, amount: (3n * SOL) / 10n },
        { who: carla, side: Side.No, amount: SOL / 5n },
        { who: carla, side: Side.No, amount: SOL / 10n },
      ],
      { how: "no", stopAt: "closed" },
    );
    const rpc = createSolanaRpc(run.chain.url);
    const [ana, bruno, carla] = run.bakers;
    for (const baker of [bruno, carla]) {
      const read = await readEntryWin(rpc, run.campaign, baker.address);
      const history = await readWalletHistory(rpc, baker.address);
      const put = putBy(baker.address, history.events).get(run.campaign)!;
      const back = receivedBy(baker.address, history.events).byCampaign.get(run.campaign)!;
      expect(read.touched).toBe(true);
      expect(read.win).not.toBeNull();
      expect(read.win!.put.yes).toBe(put.yes);
      expect(read.win!.put.no).toBe(put.no);
      expect(read.received).toBe(back.asBaker);
      expect(isWin(read.win!)).toBe(true);
    }
    const lost = await readEntryWin(rpc, run.campaign, ana.address);
    expect(lost.touched).toBe(true);
    expect(lost.received).toBe(0n);
    // Nothing came back: never a win (the entry may or may not be returned, as far as its joins were read).
    expect(lost.win !== null && isWin(lost.win)).toBe(false);
    const never = await readEntryWin(rpc, run.campaign, w.creator.address);
    expect(never.touched).toBe(false);
    expect(never.received).toBeNull();
  });

  test("the campaign's first baker, two joins that won: both counted", async () => {
    const w = await openingWorld();
    run = await runCycle(
      w,
      ([ana, bruno]) => [
        { who: ana, side: Side.No, amount: SOL / 10n },
        { who: bruno, side: Side.Yes, amount: SOL / 2n },
        { who: ana, side: Side.No, amount: (3n * SOL) / 10n },
      ],
      { how: "no", stopAt: "closed" },
    );
    const rpc = createSolanaRpc(run.chain.url);
    const [ana] = run.bakers;
    const read = await readEntryWin(rpc, run.campaign, ana.address);
    const history = await readWalletHistory(rpc, ana.address);
    const put = putBy(ana.address, history.events).get(run.campaign)!;
    expect(put.no).toBe((4n * SOL) / 10n);
    expect(read.win).not.toBeNull();
    expect(read.win!.put.no).toBe(put.no);
    expect(isWin(read.win!)).toBe(true);
  });
});
