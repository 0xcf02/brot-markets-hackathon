/**
 * Purpose: the house opener's campaign (flows document §3.12, §5.11; Sprint 36 lane s36b; red team item RT-5): the
 *          campaign the house-opener service opened on its schedule, found on-chain, entered 6 SOL YES and 4 SOL NO (the
 *          fee page's worked example), its mint burned so it resolves YES, the clock past its window, the keeper's
 *          settlement; what the YES winner received against the fee page's house example (9.5 SOL since lane s36f1).
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { test } from "@playwright/test";
import type { Address } from "@solana/kit";
import { decodeCampaign, Origin, PROGRAM_ID, Side, Status } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { programAccounts } from "../../scripts/surfpool/switches-ledger";
import { airdrop, balance, expectOk } from "../../scripts/validator/rpc";
import { act, addr, keeperMode, now, record, rpc, signer, SOL, step, travel, writeSupply } from "./kit";
import { readCampaign } from "./money";
import { waitFor } from "./team";

const J = "5.11 house opener (RT-5)";

test("a house campaign, 6 SOL YES against 4 SOL NO", async () => {
  test.setTimeout(900_000);
  await keeperMode("settle");
  // The next period of the house schedule (a day each, from the stack's start): due now, opened within a cycle or two.
  await travel((await now()) + 86_400n);
  await new Promise((done) => setTimeout(done, 30_000));
  const house = (await programAccounts({ rpc } as never))
    .filter((a) => a.tag === "campaign")
    .map((a) => ({ at: a.address, c: decodeCampaign({ owner: PROGRAM_ID, data: a.data }) }))
    .find((x) => x.c.origin === Origin.House && x.c.status === Status.Open);
  if (!house) {
    record(J, "the house opener opened a campaign on its schedule", "fails", "no open house campaign found");
    return;
  }
  record(J, "the house opener opened a campaign on its schedule", "works", `campaign #${house.c.id}`);
  const [yes, no] = ["baker-turbo", "cocreator"];
  await airdrop(rpc, addr(yes), 10n * SOL);
  await airdrop(rpc, addr(no), 10n * SOL);
  const before = await balance(rpc, addr(yes));
  let fees = 0n;
  const ok = await step(J, "6 SOL on YES and 4 SOL on NO", async () => {
    for (const [who, side, amount] of [
      [yes, Side.Yes, 6n * SOL],
      [no, Side.No, 4n * SOL],
    ] as const) {
      const ix = await B.buildJoinCampaign({
        ...{
          baker: await signer(who),
          campaign: house.at as Address,
          metricAccount: house.c.metricAccount,
          side,
          amount,
        },
        ...{ minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0, maxTurboLamports: 0n },
      });
      const sent = expectOk(await act(who, [ix]), `${who} join`);
      if (who === yes) fees += sent.fee;
    }
  });
  if (!ok) return;
  await step(J, "the house mint burned: resolved YES, settled and closed by the keeper", async () => {
    await writeSupply(addr("house-mint"), house.c.target - 1n);
    await waitFor(house.at, [Status.InReview]);
    await travel((await readCampaign(house.at))!.reviewEndsAt + 10n);
    return waitFor(house.at, [], 600_000, true);
  });
  const payout = (await balance(rpc, addr(yes))) - before + 6n * SOL + fees;
  // The Entry and Join rents went out at the join and came back at the settlement: they net to zero here.
  record(
    J,
    "what the YES winner received against the fee page's 6/4 example",
    payout === (95n * SOL) / 10n ? "works" : "differs",
    `received ${payout} lamports back on its 6 SOL (the fee page's example: 9.5 SOL)`,
  );
});
