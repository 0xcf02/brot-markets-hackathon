/**
 * Purpose: the indexer and the read routes serve a pot the keeper drove, from the program's own events (Sprint 50, lane
 *          qs; QUESTION-FORMATS-SPEC 1.0.5 sections 7.2 to 7.9 and 9), on LiteSVM: the transactions the program landed,
 *          read back through the in-process RPC's `getSignaturesForAddress` and `getTransaction` as a node answers them,
 *          are ingested at each step of question 63's life (open with its joins, resolved, closed), in SOL and in USDC.
 *          At each step the pot route says what the chain holds; the question is named only because the real opening's
 *          bytes rebuild the real event's content hash; the pot and its Cake are one complete record; at the close every
 *          answer's books and what was settled equal what the vault held, the wallets' rows and the Crumbs rows follow
 *          Q-17 (the winner none, each loser its stake), the ranking point is the winner's, a win is shared by its
 *          settlement, and no route serves a Crumb. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";

import { handle } from "../../indexer/src/api/routes";
import { openStore } from "../../indexer/src/db/store";
import { gapIn } from "../../indexer/src/gaps";
import { createIngest } from "../../indexer/src/ingest";
import { chainEvents, writePoints } from "../../indexer/src/points";
import { noLive } from "../../indexer/tests/fake-chain";
import { readPot } from "../../../tests/brot/questions-pot-kit";
import { opened, toReview, toTheClose, type Life } from "./kit/pot-life";

const get = async (store: ReturnType<typeof openStore>, path: string) =>
  (await handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*" }).json()) as Record<string, any>;

/** The indexer on the chain the keeper drove, read as far as it goes. */
async function indexed(l: Life) {
  const store = openStore(":memory:");
  const ingest = createIngest(l.k.chain.rpc, store, { readLive: noLive, cluster: "devnet" });
  for (let i = 0; i < 6; i++) {
    const report = await ingest.refresh();
    if (report.listed === 0 && !report.waiting) break;
  }
  return store;
}

describe("the indexer serves the pot the keeper drove", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: each step of 63's life, then the books to the last unit`, async () => {
      const l = await opened(usdc);
      const { at, people } = l;
      const [A, B, C] = people.map((p) => p.address);
      const unit = usdc ? 10_000_000n : 1_000_000_000n;

      // Open, with three joins on three answers (A 2, B 1, C 1): the question named from the real opening's bytes.
      let store = await indexed(l);
      let pot = await get(store, `/api/v1/pots/${at.pot}`);
      expect(pot).toMatchObject({ pot: at.pot, opening: 1, phase: "open", complete: true, winners: null, wallets: 3 });
      expect(pot).toMatchObject({ currency: usdc ? "Usdc" : "Sol", house_demo: false, result: null, snapshot: null });
      expect(pot.review_ends_at).toBeNull(); // no result yet: no review window
      expect(pot.names).toMatchObject({ format: "MultipleChoice", answer_count: 3 });
      expect(pot.names.answers.map((a: { kind: string }) => a.kind)).toEqual(["subject", "subject", "subject"]);
      expect(pot.names.subjects.every((s: { key: string | null }) => typeof s.key === "string")).toBe(true);
      expect(pot.pools).toEqual([String(2n * unit), String(unit), String(unit)]);
      expect((await get(store, "/api/v1/pots?closed=false")).items.map((i: { pot: string }) => i.pot)).toEqual([
        at.pot,
      ]);

      // Resolved: the records final, the Cake's winners, the pot in review.
      await toReview(l);
      store = await indexed(l);
      pot = await get(store, `/api/v1/pots/${at.pot}`);
      expect(pot).toMatchObject({ phase: "in_review", complete: true, winners: [0], result: { state: "Resolved" } });
      expect(pot.records.map((r: { baseline: { final: boolean } }) => r.baseline.final)).toEqual([true, true, true]);
      expect(pot.records.every((r: { measure: { stale: boolean } }) => !r.measure.stale)).toBe(true);
      expect(JSON.stringify(pot)).not.toContain("observed");
      // Sprint 51: the route's review end is the chain's own (`Pot.review_ends_at`), on the pot and on both lists.
      const chainEnd = String(readPot(l.w, at.pot).review_ends_at);
      expect(pot.review_ends_at).toBe(chainEnd);
      expect((await get(store, "/api/v1/pots?closed=false")).items[0].review_ends_at).toBe(chainEnd);

      // Closed: every answer's books, the snapshot and what was settled, and the pot a record that is complete.
      await toTheClose(l);
      store = await indexed(l);
      pot = await get(store, `/api/v1/pots/${at.pot}`);
      expect(pot).toMatchObject({ phase: "closed", complete: true, settle_mode: "Split", winners: [0], wallets: 3 });
      expect(gapIn(store, at.pot)).toBe(false);
      expect(pot.answer_books.map((b: { pool: string; wallets: number }) => [b.pool, b.wallets])).toEqual([
        [String(2n * unit), 1],
        [String(unit), 1],
        [String(unit), 1],
      ]);
      expect(pot.settled).toMatchObject({ entries: 3, turbo_paid: "0" });
      expect(pot.settled.closed.payer).toBe(l.w.creator.address);
      const paid = BigInt(pot.settled.paid);
      expect(paid > 2n * unit).toBe(true);
      expect(BigInt(pot.snapshot.distributable) >= paid).toBe(true);
      expect((await get(store, "/api/v1/pots?closed=true")).items.map((i: { pot: string }) => i.pot)).toEqual([at.pot]);
      expect((await get(store, "/api/v1/pots?closed=false")).items).toEqual([]);

      // The wallets' rows: A made money, B and C lost their stake; nobody is told a Crumb.
      const rowA = (await get(store, `/api/v1/wallets/${A}/pot-entries`)).items[0];
      const rowB = (await get(store, `/api/v1/wallets/${B}/pot-entries`)).items[0];
      expect([rowA.put_in, rowA.received, rowA.settled]).toEqual([String(2n * unit), String(paid), true]);
      expect([rowB.put_in, rowB.received, rowB.net]).toEqual([String(unit), "0", String(-unit)]);
      expect(JSON.stringify([rowA, rowB])).not.toMatch(/usd_micros|crumb|point/i);

      // Q-17: the loser's net loss is its Crumbs input, the winner has none; the point is the winner's alone.
      const crumbs = store.db.query("SELECT baker, losing_lamports, state FROM crumbs_inputs ORDER BY baker").all();
      expect(crumbs).toEqual(
        [B, C].sort().map((baker) => ({ baker, losing_lamports: String(unit), state: "counted" })),
      );
      await writePoints(store, await noLive());
      const points = store.db.query("SELECT wallet, points FROM points").all() as { wallet: string; points: number }[];
      expect(Object.fromEntries(points.map((p) => [p.wallet, p.points]))).toEqual({ [A!]: 1, [B!]: 0, [C!]: 0 });
      expect(chainEvents(store).some((e) => e.name === "PotClosed")).toBe(true);

      // A shared win: A's settlement, never the losers'.
      const settled = store.db
        .query(
          "SELECT signature, ix_index, inner_index, json_extract(data, '$.baker') AS baker FROM events WHERE name = 'PotEntrySettled'",
        )
        .all() as { signature: string; ix_index: number; inner_index: number; baker: string }[];
      const key = (b: string) => {
        const e = settled.find((x) => x.baker === b)!;
        return `${e.signature}.${e.ix_index}.${e.inner_index}`;
      };
      expect(await get(store, `/api/v1/pot-wins/${key(A!)}`)).toMatchObject({
        answer: 0,
        back: { amount: String(paid) },
      });
      expect((await get(store, `/api/v1/pot-wins/${key(B!)}`)).error.code).toBe("not_found");
    }, 180_000);
  }
});
