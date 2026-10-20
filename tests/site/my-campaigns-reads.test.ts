/**
 * Purpose: what "My campaigns" reads beyond the rows: the indexer's entries of each campaign the wallet opened, page
 *          after page (an unknown campaign counted apart, any other failure thrown), and the countdown of a live
 *          campaign by its state (my-entries/clock.ts). Filter: `bun test tests/ -t "my campaigns reads"`.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
import { describe, expect, test } from "bun:test";

import { clockOf } from "../../app/features/my-entries/clock";
import { entriesByTime } from "../../app/features/my-campaigns/use-entries-by-time";
import { ApiError, type ActivityPage } from "../../app/lib/api-client";

describe("my campaigns reads", () => {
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
      { at: 2n, lamports: 300n, baker: "B" },
      { at: 1n, lamports: 200n, baker: "B" },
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
