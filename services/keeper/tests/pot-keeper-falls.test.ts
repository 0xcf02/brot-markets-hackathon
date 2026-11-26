/**
 * Purpose: question 63's twin, "which of BTC, SOL and ETH falls most" (F4 with `order_desc`, QUESTION-FORMATS-SPEC 1.0.5
 *          sections 5.1 and 9; Sprint 50, lane qs, the fix round: coordinator L4), driven end to end by the keeper on
 *          LiteSVM with the binary, in SOL and USDC: the same prices as 63's test (BTC +10%, SOL +5%, ETH down), so
 *          the answer that rises most loses and the one that falls most (ETH, answer 2) wins; the pot is tallied, paid and
 *          closed to the last unit, and the indexer names the question as descending and the winner as answer 2.
 *          Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { expect, test } from "bun:test";

import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { handle } from "../../indexer/src/api/routes";
import { openStore } from "../../indexer/src/db/store";
import { createIngest } from "../../indexer/src/ingest";
import { noLive } from "../../indexer/tests/fake-chain";
import { holds, opened, toReview, toTheClose } from "./kit/pot-life";

for (const usdc of [false, true]) {
  test(`${usdc ? "USDC" : "SOL"}: the answer that falls most wins, and the pot closes to the last unit`, async () => {
    const l = await opened(usdc, { ask: { orderDesc: 1 } });
    const { w, at, k, people } = l;
    const unit = usdc ? 10_000_000n : 1_000_000_000n;
    const [a, c] = [await holds(l, people[0]!.address), await holds(l, people[2]!.address)];
    await toReview(l);
    await toTheClose(l);
    for (const account of l.accounts) expect(gone(w, account)).toBe(true);
    expect(await total(w, l.wallets, l.accounts, usdc)).toEqual(l.before);
    // A (BTC, the one that rose most) lost its stake, paid at its join: nothing comes back; C (ETH, the one that fell) gained.
    expect((await holds(l, people[0]!.address)) - a < unit / 2n).toBe(true); // only its joins' rents come back
    expect((await holds(l, people[2]!.address)) > c).toBe(true);
    const store = openStore(":memory:");
    await createIngest(k.chain.rpc, store, { readLive: noLive, cluster: "devnet" }).refresh();
    const pot = (await handle(store, new Request(`http://x/api/v1/pots/${at.pot}`), {
      corsOrigin: "*",
    }).json()) as Record<string, any>;
    expect(pot).toMatchObject({ phase: "closed", complete: true, winners: [2] });
    expect(pot.names.order_desc).toBe(true);
    expect(k.alerts.filter((x) => x.startsWith("pot_step_spent"))).toEqual([]);
  }, 120_000);
}
