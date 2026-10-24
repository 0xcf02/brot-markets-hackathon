/**
 * Purpose: what "My campaigns" reads beyond the rows: the indexer's activity of each campaign the wallet opened, page
 *          after page (its entries, the 1% and the prize that reached this wallet and no one else, when it opened and
 *          closed; an unknown campaign counted apart, any other failure thrown), the ledger built on it (the indexer's
 *          settlements for the campaigns it knows, the history's events for the rest), and the countdown of a live
 *          campaign by its state (my-entries/clock.ts). Filter: `bun test tests/ -t "my campaigns reads"`.
 * Version: 0.2.0 (the settlements, the moments and the ledger; 0.1.0, the entries and the countdown)
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
import { describe, expect, test } from "bun:test";

import { clockOf } from "../../app/features/my-entries/clock";
import type { DecodedEvent } from "@brot/sdk/read";
import type { Row } from "../../app/features/my-entries/model";
import { NOTHING } from "../../app/features/my-entries/received";
import { movesOf } from "../../app/features/my-campaigns/ledger";
import { activitiesOf } from "../../app/features/my-campaigns/use-entries-by-time";
import { ApiError, type ActivityPage } from "../../app/lib/api-client";

describe("my campaigns reads", () => {
  test("the indexer's activity page after page: entries, what reached this wallet, the moments", async () => {
    const pages: Record<string, ActivityPage[]> = {
      a: [
        page(
          [
            entry("2", "300"),
            { type: "event", block_time: "5", name: "CampaignClosed" },
            settlement("6", ME, "creator", "40"),
            settlement("6", "Other", "creator", "99"),
            settlement("7", ME, "opener", "0"),
          ],
          "2",
        ),
        page([{ type: "event", block_time: "0", name: "CampaignOpened" }, entry("1", "200")], null),
      ],
    };
    const asked: (string | undefined)[] = [];
    const client = {
      async getCampaignActivity(address: string, query: { before?: string }) {
        asked.push(query.before);
        if (address === "unknown") throw new ApiError("not_found", 404, "no such campaign");
        if (address === "down") throw new ApiError("unreachable", 0, "no answer");
        return pages[address].shift()!;
      },
    };
    const read = await activitiesOf(["a", "unknown"], ME, client);
    expect(read.entries).toEqual([
      { at: 2n, lamports: 300n, baker: "B" },
      { at: 1n, lamports: 200n, baker: "B" },
    ]);
    expect(read.byCampaign).toEqual(new Map([["a", 500n]]));
    expect(read.moves).toEqual([{ at: 6n, kind: "share", lamports: 40n }]); // not another wallet's, not a zero prize
    expect(read.openedAt).toEqual(new Map([["a", 0n]]));
    expect(read.closedAt).toEqual(new Map([["a", 5n]]));
    expect(read.unknown).toBe(1);
    expect(asked.sort()).toEqual(["2", undefined, undefined].sort());
    await expect(activitiesOf(["down"], ME, client)).rejects.toThrow("no answer");
  });

  test("the ledger: the indexer's settlements and opening times where it knows the campaign, the history elsewhere", () => {
    const row = (campaign: string, at: bigint): Row => ({
      campaign,
      id: campaign,
      title: campaign,
      sentence: null,
      state: "paid",
      sides: { yes: 0n, no: 0n },
      payout: { kind: "none" },
      received: NOTHING,
      opener: null,
      isCreator: true,
      pot: null,
      team: false,
      opening: { paid: 9n, at },
      clock: null,
      pending: false,
    });
    const event = (name: string, data: Record<string, unknown>, blockTime: bigint) =>
      ({
        name,
        data,
        blockTime,
        slot: 1n,
        key: { signature: "s", ixIndex: 0, innerIndex: 0 },
      }) as unknown as DecodedEvent;
    const events = [
      event("CreatorShareSettled", { campaign: "known", creator: ME, amount: 40n }, 6n), // the indexer's instead
      event("CreatorShareSettled", { campaign: "old", creator: ME, amount: 3n }, 8n),
    ];
    const indexed = {
      moves: [{ at: 6n, kind: "share" as const, lamports: 40n }],
      byCampaign: new Map([["known", 500n]]),
      openedAt: new Map([["known", 1n]]),
      closedAt: new Map<string, bigint>(),
    };
    expect(movesOf(ME, [row("known", 100n), row("old", 200n)], events, new Map(), indexed)).toEqual([
      { at: 1n, kind: "opening", lamports: 9n },
      { at: 200n, kind: "opening", lamports: 9n },
      { at: 6n, kind: "share", lamports: 40n },
      { at: 8n, kind: "share", lamports: 3n },
    ]);
  });

  test("a live campaign's countdown: entries closing, then the deadline, then the review's end", () => {
    const c = { entriesCloseAt: 100n, deadlineAt: 200n, reviewEndsAt: 300n };
    expect(clockOf(c, "open", 40n)).toEqual({ kind: "entries", left: 60n });
    expect(clockOf(c, "open", 150n)).toEqual({ kind: "deadline", left: 50n });
    expect(clockOf(c, "closed", 150n)).toEqual({ kind: "deadline", left: 50n });
    expect(clockOf(c, "closed", 250n)).toBeNull();
    expect(clockOf(c, "in_review", 250n)).toEqual({ kind: "review", left: 50n });
    expect(clockOf(c, "contested", 250n)).toBeNull();
    expect(clockOf(c, "final", 50n)).toBeNull();
  });
});

const ME = "Me1111111111111111111111111111111111111111";

function settlement(time: string, recipient: string, role: "creator" | "opener", paid: string) {
  return { type: "settlement" as const, block_time: time, recipient, role, paid };
}

function entry(time: string, amount: string) {
  return { type: "entry" as const, block_time: time, seq: time, baker: "B", side: "yes" as const, amount };
}

function page(items: ActivityPage["items"], next: string | null): ActivityPage {
  return { as_of_slot: "1", chain_time: "1", campaign: "a", opening: 1, items, next_before: next };
}
