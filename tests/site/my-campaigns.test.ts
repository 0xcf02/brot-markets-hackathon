/**
 * Purpose: "My campaigns" as values (app/features/my-campaigns/model.ts): a wallet that only entered has opened
 *          nothing, so the page shows the invitation; a creator's campaigns split into live and answered by their
 *          state; the entries add up over the accounts still on-chain and a closed one is counted apart; the 1%
 *          received is the account's own amount once sent, else the events', and never counts what is still due or
 *          kept in the vault; a live campaign's estimate rounds down as the program does, and a team campaign has none.
 *          Then through a whole cycle on LiteSVM, read the way the page reads it: the creator's share is waiting while
 *          settling and received once paid, the closed campaign's pot is counted apart, and a baker sees the invitation.
 *          Filter: `bun test tests/ -t "my campaigns"`.
 * Version: 0.1.1 (Sprint 34: the example takes its share rate)
 * Sprint:  the creator's page (after Sprint 19's creation box); 34
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc } from "@solana/kit";

import { decodeCampaign, Side } from "@brot/sdk/read";

import { MC } from "../../app/features/my-campaigns/copy";
import {
  creatorView,
  EXAMPLE_ENTRIES,
  liveShare,
  ONE_PERCENT_BPS,
  openedCount,
  shareOf,
} from "../../app/features/my-campaigns/model";
import { readWalletHistory } from "../../app/features/my-entries/history";
import { loadMyEntries } from "../../app/features/my-entries/load";
import { myEntries, type Row } from "../../app/features/my-entries/model";
import { NOTHING } from "../../app/features/my-entries/received";
import { openingWorld } from "../brot/opening";
import { landVia, settleVia } from "./cycle";
import { runCycle, type Cycle } from "./cycle-run";
import { rawOf } from "./support";

const SOL = 1_000_000_000n;
const pot = (yes: bigint, no: bigint) => ({ yes, no, prize: 4n * SOL, shareBps: ONE_PERCENT_BPS });

function row(campaign: string, change: Partial<Row> = {}): Row {
  return {
    campaign,
    id: campaign,
    title: `Campaign ${campaign}`,
    sentence: null,
    state: "open",
    sides: { yes: 0n, no: 0n },
    payout: { kind: "none" },
    received: NOTHING,
    opener: null,
    isCreator: true,
    pot: pot(0n, 0n),
    team: false,
    opening: null,
    clock: null,
    pending: false,
    ...change,
  };
}

const final = (share: NonNullable<Row["opener"]>["share"]): Row["opener"] => ({
  share,
  prizeBack: 0n,
  openingFeeBack: 0n,
  prizeSent: false,
});

describe("my campaigns", () => {
  test("a wallet that only entered campaigns has opened none: the invitation", () => {
    const view = creatorView({ rows: [row("a", { isCreator: false, sides: { yes: SOL, no: 0n } })] });
    expect(openedCount(view)).toBe(0);
    expect(view.entries).toBe(0n);
  });

  test("live and answered by state, entries over the accounts still on-chain, closed ones counted apart", () => {
    const view = creatorView({
      rows: [
        row("open", { pot: pot(3n * SOL, 2n * SOL) }),
        row("review", { state: "in_review", pot: pot(SOL, SOL) }),
        row("contested", { state: "contested", pot: pot(0n, SOL) }),
        row("paid", { state: "paid", pot: pot(5n * SOL, 0n) }),
        row("void", { state: "void", pot: pot(SOL / 2n, 0n) }),
        row("gone", { state: "closedAccount", pot: null }),
      ],
    });
    expect(view.live.map((r) => r.campaign)).toEqual(["open", "review", "contested"]);
    expect(view.answered.map((r) => r.campaign)).toEqual(["paid", "void", "gone"]);
    expect(openedCount(view)).toBe(6);
    expect(view.entries).toBe(13n * SOL + SOL / 2n);
    expect(view.uncounted).toBe(1);
  });

  test("the 1% received: the account's amount once sent, else the events; due and reserved wait", () => {
    const view = creatorView({
      rows: [
        // Sent, but its event lies beyond the history read: the account still says how much.
        row("paid", { state: "paid", opener: final({ status: "paid", amount: 70_000_000n }) }),
        // Closed: only the events can say it.
        row("gone", { state: "closedAccount", pot: null, received: { ...NOTHING, asCreator: 30_000_000n } }),
        row("due", { state: "final", opener: final({ status: "due", amount: 5_000_000n }) }),
        row("kept", { state: "paid", opener: final({ status: "reserved", amount: 800_000n }) }),
        row("void", { state: "void", opener: final({ status: "none" }) }),
      ],
    });
    expect(view.shareReceived).toBe(100_000_000n);
    expect(view.shareWaiting).toBe(5_800_000n);
  });

  test("a live campaign's estimate rounds down; none for a team campaign, an empty pot or a final one", () => {
    expect(liveShare(row("a", { pot: pot(1_234_567_891n, 0n) }))).toBe(12_345_678n);
    expect(liveShare(row("team", { team: true, pot: pot(SOL, SOL) }))).toBeNull();
    expect(liveShare(row("empty"))).toBeNull();
    expect(liveShare(row("final", { state: "final", opener: final({ status: "due", amount: 1n }) }))).toBeNull();
  });

  test("the invitation's example is the program's arithmetic: 250 SOL entered, 2.5 SOL", () => {
    expect(shareOf(EXAMPLE_ENTRIES, ONE_PERCENT_BPS)).toBe(2_500_000_000n);
    expect(MC.empty.example("250", "2.5", ONE_PERCENT_BPS)).toContain("An example, not a promise");
  });
});

let run: Cycle | null = null;
afterEach(() => run?.chain.close());

describe("my campaigns through a cycle", () => {
  test("the creator's 1% waits while settling, then counts as received; a baker opened nothing", async () => {
    const w = await openingWorld();
    run = await runCycle(
      w,
      ([ana, bruno]) => [
        { who: ana, side: Side.Yes, amount: SOL / 2n },
        { who: bruno, side: Side.No, amount: (3n * SOL) / 10n },
      ],
      { how: "no", stopAt: "settling" },
    );
    const { chain, campaign, keeper, bakers } = run;
    const rpc = createSolanaRpc(chain.url);
    const viewOf = async (wallet: string) => {
      const history = await readWalletHistory(rpc, wallet);
      return creatorView(myEntries(wallet, await loadMyEntries(rpc, wallet, [campaign]), history.events));
    };
    const c = decodeCampaign(rawOf(w, campaign));
    expect(c.creatorShare).toBeGreaterThan(0n);

    expect(openedCount(await viewOf(bakers[0].address))).toBe(0);
    const settling = await viewOf(w.creator.address);
    expect(settling.answered.map((r) => r.state)).toEqual(["final"]);
    expect(settling.entries).toBe(c.poolYes + c.poolNo);
    expect(settling.entries).toBe((8n * SOL) / 10n);
    expect(settling.shareWaiting).toBe(c.creatorShare);
    expect(settling.shareReceived).toBe(0n);
    // What opening cost, from the account, at the opening's block time; no countdown once the result is final.
    expect(settling.answered[0].opening).toMatchObject({ paid: c.openingPaidLamports });
    expect(settling.answered[0].opening?.paid).toBeGreaterThan(0n);
    expect(settling.answered[0].clock).toBeNull();

    // The runner funds three bakers; only the two that joined have an entry to settle.
    const joined = run.placed.map((b) => b.who.address);
    const settled = await settleVia(w, chain, keeper, campaign, joined);
    await landVia(chain, keeper, [await settled.close()]);
    const closed = await viewOf(w.creator.address);
    expect(closed.answered.map((r) => r.state)).toEqual(["closedAccount"]);
    expect(closed.uncounted).toBe(1);
    expect(closed.entries).toBe(0n);
    expect(closed.shareWaiting).toBe(0n);
    expect(closed.shareReceived).toBe(c.creatorShare);
  });
});
