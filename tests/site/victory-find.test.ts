/**
 * Purpose: the site-wide win notification's read (features/victory/find-wins.ts) on a whole cycle run through the
 *          program in LiteSVM behind the recording RPC, to the campaign's close: the winner's newest transactions name
 *          the campaign that paid it, and its win is found with the closed campaign the lookup gives; the loser's
 *          settlement paid nothing; a campaign not closed yet in the read API, or a win this browser has seen, is not
 *          announced; a settlement outside an opening's life is not that opening's.
 *          Filter: `bun test tests/ -t "victory find"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc } from "@solana/kit";
import { Side } from "@brot/sdk/read";
import type { ClosedCampaign } from "@brot/sdk/schemas";

import { findWins, paidCampaigns, settledIn } from "../../app/features/victory/find-wins";
import { isWin, type Win } from "../../app/features/victory/model";
import { forgetReads } from "../../app/features/victory/read";
import { markSeen } from "../../app/features/victory/seen";
import { openingWorld } from "../brot/opening";
import { runCycle, SOL, type Cycle } from "./cycle-run";

let run: Cycle | null = null;
afterEach(() => {
  run?.chain.close();
  forgetReads();
});

const closed = (campaign: string, at: Partial<Record<keyof ClosedCampaign, unknown>> = {}) =>
  ({ campaign, id: "7", opening: 1, opens_at: "0", closed_at: null, closed_slot: "1", ...at }) as ClosedCampaign;

/** A browser's localStorage for the seen flag, removed after the test (the other tests run without `window`). */
function withStorage<T>(body: () => Promise<T>): Promise<T> {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
  const g = globalThis as { window?: unknown };
  g.window = { localStorage: storage, sessionStorage: storage };
  return body().finally(() => delete g.window);
}

describe("victory find", () => {
  test("the winner's paid campaign and win are found; the loser's, a campaign not closed, a seen win are not", async () => {
    const w = await openingWorld();
    run = await runCycle(
      w,
      ([ana, bruno]) => [
        { who: ana, side: Side.Yes, amount: SOL / 2n },
        { who: bruno, side: Side.No, amount: SOL / 5n },
      ],
      { how: "no", stopAt: "closed" },
    );
    const rpc = createSolanaRpc(run.chain.url);
    const [ana, bruno] = run.bakers;
    const c = run.campaign;
    const lookup = async (at: string) => (at === c ? closed(c) : null);

    expect(await paidCampaigns(rpc, bruno.address)).toEqual([c]);
    expect(await paidCampaigns(rpc, ana.address)).toEqual([]);
    const found = await findWins(rpc, bruno.address, lookup);
    expect(found.map((f) => f.campaign)).toEqual([c]);
    expect(found[0]!.item.id).toBe("7");
    expect(isWin(found[0]!.win)).toBe(true);
    expect(await findWins(rpc, ana.address, lookup)).toEqual([]);
    // Not closed yet in the read API (or the indexer behind): nothing now, looked at again later.
    expect(await findWins(rpc, bruno.address, async () => null)).toEqual([]);

    await withStorage(async () => {
      expect(await findWins(rpc, bruno.address, lookup)).toHaveLength(1);
      markSeen(c, bruno.address);
      expect(await findWins(rpc, bruno.address, lookup)).toEqual([]);
    });
  });

  test("a settlement outside an opening's life is not that opening's", () => {
    const win: Win = {
      put: { yes: SOL, no: 0n, turbo: 0n, voucher: 0n },
      back: { amount: 2n * SOL, turbo: 0n },
      settledAt: 500n,
    };
    expect(settledIn(win, closed("C", { opens_at: "100", closed_at: "600" }))).toBe(true);
    expect(settledIn(win, closed("C", { opens_at: "100", closed_at: "500" }))).toBe(true);
    expect(settledIn(win, closed("C", { opens_at: "501" }))).toBe(false);
    expect(settledIn(win, closed("C", { opens_at: "100", closed_at: "499" }))).toBe(false);
    expect(settledIn({ ...win, settledAt: null }, closed("C", { opens_at: "900" }))).toBe(true);
  });
});
