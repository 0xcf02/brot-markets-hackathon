/**
 * Purpose: the periods of "My campaigns" as values: UTC days, weeks from Monday and months; the last periods of a grain
 *          with the entries, the 1% received, what opening cost and the net in each; the creator's moves from its
 *          history (an opening, its 1%, a returned prize, a reserved 1% the close paid); the all-time figures (a pot
 *          from the chain, a closed campaign from the indexer, else not counted) and the estimate of every live pot;
 *          the indexer's entries page after page, an unknown campaign apart and any other failure thrown; and the
 *          countdown of a live campaign by state. Filter: `bun test tests/ -t "my campaigns periods"`.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
import { describe, expect, test } from "bun:test";
import type { DecodedEvent } from "@brot/sdk/read";

import { clockOf } from "../../app/features/my-entries/clock";
import type { Row } from "../../app/features/my-entries/model";
import { NOTHING } from "../../app/features/my-entries/received";
import { movesOf } from "../../app/features/my-campaigns/ledger";
import { allTimeOf, creatorView, estimateOf } from "../../app/features/my-campaigns/model";
import { currentOf, netOf, seriesOf, signedSol, startOf } from "../../app/features/my-campaigns/periods";
import { entriesByTime } from "../../app/features/my-campaigns/use-entries-by-time";
import { ApiError, type ActivityPage } from "../../app/lib/api-client";

const SOL = 1_000_000_000n;
const at = (iso: string) => BigInt(Date.parse(iso) / 1000);
const ME = "Me1111111111111111111111111111111111111111";

function row(campaign: string, change: Partial<Row> = {}): Row {
  return {
    campaign,
    id: campaign,
    title: campaign,
    sentence: null,
    state: "open",
    sides: { yes: 0n, no: 0n },
    payout: { kind: "none" },
    received: NOTHING,
    opener: null,
    isCreator: true,
    pot: { yes: 0n, no: 0n, prize: 4n * SOL, shareBps: 100 },
    team: false,
    opening: null,
    clock: null,
    pending: false,
    ...change,
  };
}

const event = (name: string, data: Record<string, unknown>, when: bigint | null) =>
  ({
    name,
    data,
    blockTime: when,
    slot: 1n,
    key: { signature: "s", ixIndex: 0, innerIndex: 0 },
  }) as unknown as DecodedEvent;

describe("my campaigns periods", () => {
  test("UTC days, weeks from Monday and months", () => {
    const sunday = at("2026-10-18T23:59:59Z");
    expect(startOf(sunday, "day")).toBe(Number(at("2026-10-18T00:00:00Z")));
    expect(startOf(sunday, "week")).toBe(Number(at("2026-10-12T00:00:00Z")));
    expect(startOf(at("2026-10-19T00:00:00Z"), "week")).toBe(Number(at("2026-10-19T00:00:00Z")));
    expect(startOf(sunday, "month")).toBe(Number(at("2026-10-01T00:00:00Z")));
    expect(startOf(at("2026-01-01T03:00:00Z"), "week")).toBe(Number(at("2025-12-29T00:00:00Z")));
  });

  test("the last periods, oldest first, with each figure where its moment falls and the net below zero", () => {
    const now = at("2026-10-20T12:00:00Z");
    const inputs = {
      entries: [
        { at: at("2026-10-20T01:00:00Z"), lamports: 2n * SOL },
        { at: at("2026-10-19T08:00:00Z"), lamports: SOL },
        { at: null, lamports: 7n * SOL }, // no block time: in no period
      ],
      moves: [
        { at: at("2026-10-19T09:00:00Z"), kind: "opening" as const, lamports: 4n * SOL },
        { at: at("2026-10-20T02:00:00Z"), kind: "share" as const, lamports: SOL / 100n },
        { at: at("2026-10-20T03:00:00Z"), kind: "prize" as const, lamports: SOL / 2n },
      ],
    };
    const days = seriesOf(inputs, "day", now);
    expect(days).toHaveLength(14);
    expect(days[13].start).toBe(Number(at("2026-10-20T00:00:00Z")));
    expect(days[13].figures).toEqual({ entries: 2n * SOL, share: SOL / 100n, paid: 0n, back: SOL / 2n + SOL / 100n });
    expect(days[12].figures).toEqual({ entries: SOL, share: 0n, paid: 4n * SOL, back: 0n });
    const current = currentOf(inputs, now);
    expect(current.week.entries).toBe(3n * SOL); // Monday the 19th and Tuesday the 20th
    expect(netOf(current.month)).toBe(SOL / 2n + SOL / 100n - 4n * SOL);
    expect(signedSol(netOf(current.month))).toBe("−3.49 SOL");
    expect(seriesOf(inputs, "month", now, 3).map((p) => p.figures.entries)).toEqual([0n, 0n, 3n * SOL]);
  });

  test("the creator's moves: openings from the rows, its 1%, a returned prize and a 1% the close paid", () => {
    const rows = [
      row("a", { opening: { paid: 4n * SOL, at: 100n } }),
      row("team", { team: true, opening: { paid: 0n, at: 101n } }),
      row("baker", { isCreator: false, opening: null }),
    ];
    const events = [
      event("CreatorShareSettled", { campaign: "a", creator: ME, amount: 5n }, 200n),
      event("CreatorShareSettled", { campaign: "x", creator: "Other", amount: 9n }, 201n),
      event("PrizeSettled", { campaign: "v", recipient: ME, prizeReturned: 30n, openingFeeReturned: 3n }, 300n),
      event("CampaignClosed", { campaign: "c", rentPayer: ME }, 400n),
      event("CampaignClosed", { campaign: "d", rentPayer: ME }, 401n),
    ];
    expect(movesOf(ME, rows, events, new Map([["c", 7n]]))).toEqual([
      { at: 100n, kind: "opening", lamports: 4n * SOL },
      { at: 200n, kind: "share", lamports: 5n },
      { at: 300n, kind: "prize", lamports: 33n },
      { at: 400n, kind: "share", lamports: 7n },
    ]);
  });

  test("all time: each pot from the chain, a closed campaign from the indexer, else not counted; the live estimate", () => {
    const view = creatorView({
      rows: [
        row("live", { pot: { yes: 3n * SOL, no: 2n * SOL, prize: 0n, shareBps: 100 } }),
        row("team", { team: true, pot: { yes: SOL, no: 0n, prize: 0n, shareBps: 0 } }),
        row("indexed", { state: "closedAccount", pot: null, received: { ...NOTHING, asCreator: 40n } }),
        row("gone", { state: "closedAccount", pot: null }),
      ],
    });
    const moves = [
      { at: 1n, kind: "opening" as const, lamports: 4n * SOL },
      { at: 2n, kind: "prize" as const, lamports: SOL },
    ];
    const { figures, uncounted } = allTimeOf(view, moves, new Map([["indexed", 8n * SOL]]));
    expect(figures).toEqual({ entries: 14n * SOL, share: 40n, paid: 4n * SOL, back: SOL + 40n });
    expect(uncounted).toBe(1);
    expect(allTimeOf(view, moves, null).uncounted).toBe(2);
    expect(estimateOf(view)).toBe(SOL / 20n); // 1% of the live pot; the team campaign pays no 1%
  });

  test("the indexer's entries page after page; an unknown campaign apart; any other failure thrown", async () => {
    const pages: Record<string, ActivityPage[]> = {
      a: [
        page([entry("2", "300"), { type: "event", block_time: "5", name: "CampaignResolved" }], "2"),
        page([entry("1", "200")], null),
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
    const read = await entriesByTime(["a", "unknown"], client);
    expect(read.entries).toEqual([
      { at: 2n, lamports: 300n },
      { at: 1n, lamports: 200n },
    ]);
    expect(read.byCampaign).toEqual(new Map([["a", 500n]]));
    expect(read.unknown).toBe(1);
    expect(asked).toEqual([undefined, "2", undefined]);
    await expect(entriesByTime(["down"], client)).rejects.toThrow("no answer");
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

function entry(time: string, amount: string) {
  return { type: "entry" as const, block_time: time, seq: time, baker: "B", side: "yes" as const, amount };
}

function page(items: ActivityPage["items"], next: string | null): ActivityPage {
  return { as_of_slot: "1", chain_time: "1", campaign: "a", opening: 1, items, next_before: next };
}
