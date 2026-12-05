/**
 * Purpose: R3's money, held to the ONE LiteSVM test that asserts absolute amounts (tests/brot/questions-ledger-money.test.ts, "the honest
 *          row"): question 121 with a YES baker and a NO baker at the opening and a YES baker 2,000 s later, 1 SOL each, the same total at
 *          the line and the crossing's time the poster names between the joins. The late YES baker is returned whole, the early YES baker is
 *          paid 0.88 SOL net, the NO baker loses its 1 SOL, Brot's fee is 0.1 SOL: the amounts are asserted here against THAT test's numbers,
 *          not against the SDK. SOL only, as that test.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import { Side } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { expectOk, send } from "../../validator/rpc";
import { joinOne, record, tallyAndFinalize } from "./campaign-flow";
import { payAll } from "./campaign-pay";
import { openCakeCampaign, readCake, resolveCake } from "./cake-flow";
import { rent } from "./facts";
import { DATA_HASH, onGrid, programs, questionOf, start } from "./q-ledger";
import type { Scenario } from "./scenarios";
import { advance, check, nowOf, SOL, wallet, type QWorld } from "./world";

const money: Scenario = async (w: QWorld) => {
  const { cx, poster } = await start(w, false);
  const deadlineAt = onGrid((await nowOf(w)) + 7n * 86_400n);
  const q = questionOf(121, await programs(), deadlineAt);
  const opening = await openCakeCampaign(cx, q, "question 121 (money)", { house: true });
  expectOk(await opening.send(), "the house's opening");
  const t0 = await nowOf(w);
  const [a, b, c] = [await wallet(w, 5n), await wallet(w, 5n), await wallet(w, 5n)];
  expectOk(await joinOne(cx, a, opening.campaign, opening.cake, Side.Yes, SOL), "A joins YES at the opening");
  expectOk(await joinOne(cx, b, opening.campaign, opening.cake, Side.No, SOL), "B joins NO at the opening");
  await advance(w, 2_000n);
  expectOk(await joinOne(cx, c, opening.campaign, opening.cake, Side.Yes, SOL), "C joins YES 2,000 s later");
  record(cx, "question 121 (money)", opening.campaign, [opening.creator.address, a.address, b.address, c.address]);
  await advance(w, deadlineAt + 10n - (await nowOf(w)));
  expectOk(
    await send(w.rpc, cx.keeper, [await B.buildLedgerClockRecord({ owner: opening.campaign, subjectCount: 1 })]),
    "the Clock record",
  );
  const cake = await readCake(cx, opening.cake);
  const crossingTime = t0 + 1_000n;
  const args = {
    ...{
      ruleHash: Uint8Array.from(cake.content.ruleHash),
      fromSlot: cake.createdSlot,
      toSlot: cake.records[0]!.measureSlot,
    },
    ...{ totals: [q.line!, 0n] as [bigint, bigint], crossed: true, dataHash: DATA_HASH },
    ...{ crossingSlot: cake.createdSlot, crossingTime },
  };
  expectOk(
    await send(w.rpc, poster, [await B.buildLedgerPost({ poster, owner: opening.campaign, args })]),
    "ledger_post",
  );
  await resolveCake(cx, opening.campaign, opening.cake);
  await advance(w, 61n);
  await tallyAndFinalize(cx);
  const paid = await payAll(cx, { outcome: "Yes", lateAfter: crossingTime });
  // The LiteSVM test's numbers: A +0.88 SOL net, B -1 SOL (nothing back), C 0 net (its stake back whole); Brot's fee 0.1 SOL.
  const rents = (await rent(cx, 192)) + (await rent(cx, 160));
  const due = (who: string) => paid.owed.get(who)!.sol;
  check(
    due(a.address) === SOL + 880_000_000n + rents,
    `A is due ${due(a.address)}: LiteSVM says 1 SOL + 0.88 SOL + rents`,
  );
  check(due(b.address) === rents, `B is due ${due(b.address)}: LiteSVM says nothing back but rents`);
  check(
    due(c.address) === SOL + rents,
    `C is due ${due(c.address)}: LiteSVM says its 1 SOL back whole, as it joined after the crossing`,
  );
  return "the honest row: A +0.88 SOL, B -1 SOL, C 0, each as LiteSVM's own numbers say";
};

export const ledgerMoneyRuns: Record<string, Scenario> = { "121m": money };
