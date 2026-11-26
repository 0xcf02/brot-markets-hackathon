/**
 * Purpose: a pot's held payout (`PayoutReserved`, event 40) in the indexer and the keeper (Sprint 50 pass 2 and its fix
 *          round, lane qs; lane qp's fix round: a closed USDC account takes the escrow, so the event is now emitted only for
 *          the creator's SOL share that its empty wallet cannot take, once, naming the pot in its `campaign` field and taking
 *          the pot's next `seq`), through the binary in LiteSVM, in SOL. A pot of stakes at the minimum has a share under the
 *          rent minimum; its creator's wallet is emptied; the keeper takes the pot on: the share is reserved and the close pays
 *          it with the rents. The indexer stores the event under the pot (no campaign is made of the pot, no hole is left in
 *          its `seq`), the pot's route stays complete and ends `closed`, a reserve stored before its pot's opening is adopted
 *          when the opening is written, and the keeper holds no payout for it (no `payout_held`, no error). Needs the SBF
 *          build (the devnet one).
 * Version: 0.2.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as P from "../../../tests/brot/program";
import { readPot } from "../../../tests/brot/questions-pot-kit";
import { gone } from "../../../tests/brot/questions-pot-settle-kit";
import { balance, setTime } from "../../../tests/brot/setup";
import { handle } from "../../indexer/src/api/routes";
import { openStore } from "../../indexer/src/db/store";
import { gapIn } from "../../indexer/src/gaps";
import { createIngest } from "../../indexer/src/ingest";
import { adoptReserved } from "../../indexer/src/pot-reserved";
import { noLive } from "../../indexer/tests/fake-chain";
import { opened, toReview, type Life } from "./kit/pot-life";

const get = async (store: ReturnType<typeof openStore>, path: string) =>
  (await handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*" }).json()) as Record<string, any>;

async function indexed(l: Life) {
  const store = openStore(":memory:");
  const ingest = createIngest(l.k.chain.rpc, store, { readLive: noLive, cluster: "devnet" });
  for (let i = 0; i < 6; i++) {
    const report = await ingest.refresh();
    if (report.listed === 0 && !report.waiting) break;
  }
  return store;
}

/** A SOL pot of minimum stakes whose creator's wallet is empty when the keeper settles: the share is reserved. */
async function held() {
  const l = await opened(false, { small: true });
  const { w, at, k } = l;
  const creator = readPot(w, at.pot).creator as string;
  await toReview(l);
  // The creator empties its wallet (its share is under the rent minimum, so a payment would leave it below it).
  w.client.svm.setAccount({
    ...{ address: creator as never, data: new Uint8Array(), executable: false, lamports: 0n },
    ...{ programAddress: P.SYSTEM_PROGRAM_ID, space: 0n },
  } as never);
  setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
  for (let run = 0; run < 8 && !gone(w, at.pot); run++) await k.cycle();
  return { l, w, creator };
}

describe("a pot's held payout", () => {
  test("the share an empty wallet cannot take is reserved once and the pot still closes; the indexer keeps the event under the pot", async () => {
    const { l, w } = await held();
    const { at, k } = l;
    expect(gone(w, at.pot)).toBe(true); // nothing waits for the creator's wallet
    expect(k.alerts.filter((a) => a.startsWith("payout_held"))).toEqual([]);
    expect(k.logs.filter((e) => e.event === "pot-error")).toEqual([]);
    const store = await indexed(l);
    expect(gapIn(store, at.pot)).toBe(false);
    const rows = store.db.query("SELECT campaign, subject FROM events WHERE name = 'PayoutReserved'").all() as {
      campaign: string | null;
      subject: string | null;
    }[];
    expect(rows).toEqual([{ campaign: null, subject: at.pot }]); // once
    expect(store.db.query("SELECT COUNT(*) AS n FROM campaigns WHERE id = ?").get(at.pot)).toEqual({ n: 0 });
    expect(await get(store, `/api/v1/pots/${at.pot}`)).toMatchObject({ phase: "closed", complete: true });
  }, 180_000);

  test("a reserve stored before its pot's opening is adopted when the opening is written", async () => {
    const { l } = await held();
    const store = await indexed(l);
    const { at } = l;
    // As a listing out of order leaves it: the reserve alone, under no pot, naming the pot as a campaign.
    store.db.run("UPDATE events SET subject = NULL, campaign = ? WHERE name = 'PayoutReserved'", [at.pot]);
    expect(gapIn(store, at.pot)).toBe(true);
    adoptReserved(store.db, at.pot);
    expect(gapIn(store, at.pot)).toBe(false);
    expect(store.db.query("SELECT subject FROM events WHERE name = 'PayoutReserved'").get()).toEqual({
      subject: at.pot,
    });
  }, 180_000);

  test("the creator's reserved share is paid with the rents at the close, to the creator who was the payer", async () => {
    const { creator, w } = await held();
    expect(balance(w, creator as never) > 0n).toBe(true);
  }, 180_000);
});
