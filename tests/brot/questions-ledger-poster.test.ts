/**
 * Purpose: R3's poster as a key apart (QUESTION-FORMATS-SPEC 1.0.8 sections 5.3 and 7.9; Sprint 55's fix round, Ronaldo's decisions of
 *          2026-12-03), through the binary in LiteSVM: the fifth account of the four role instructions is REQUIRED in this build
 *          (`NotEnoughAccountKeys` without it; the poster refused as a role, a team key or the next admin on each of the four), and
 *          `LedgerRules.poster` may not join an R3 campaign at any of the four joins (`OperatorCannotJoin`, whose message reads for an
 *          operator of the count), while it joins any other campaign, takes no extra account there, and is free again once unset.
 *          Needs the SBF build. Filter: `bun test tests/ -t "R3 poster"`.
 * Version: 0.1.0
 * Sprint:  55 (R3, Brot's count of the ledger; the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, lamports, type Address, type Instruction } from "@solana/kit";

import { buildAcceptAdmin, buildJoinCampaign, buildSetRoles, buildSetTeam, buildTransferAdmin } from "@brot/sdk/tx";

import { join, nextJoinIndex, readCampaign } from "./flows";
import { ro } from "./instructions";
import { decode, encode } from "./layouts";
import * as P from "./program";
import { openCake } from "./questions-cake-flow";
import { Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { adminSetLedgerIx, ask, ledgerWorld, openLedger } from "./questions-ledger-kit";
import { sealedEntryIx } from "./sealed-support";
import { expectError, expectOk, now, send, type World } from "./setup";
import { LEDGER_RULES } from "./structs-questions-config";
import type { UsdcWorld } from "./usdc-support";
import { seederIx, spendIx } from "./vouchers";

type Signer = Awaited<ReturnType<typeof generateKeyPairSigner>>;
const none = P.SYSTEM_PROGRAM_ID as Address;
const keys = (sent: Awaited<ReturnType<typeof send>>) =>
  expect(!sent.ok && sent.error.includes("NotEnoughAccountKeys")).toBe(true);
const fund = (w: World, who: Signer) => w.client.svm.airdrop(who.address, lamports(10_000n * P.SOL));

/**
 * The four role instructions as the IDL shapes them (four accounts: built for "mainnet", whose build has no ledger; the kit adds the fifth in `send`, and
 * `{ bare: true }` sends the four to the devnet binary to show it refuses them), aimed at `key`, and a cancelling transfer.
 */
async function roleFour(w: World & { admin: Signer }, key: Address) {
  return {
    roles: await buildSetRoles({
      cluster: "mainnet",
      admin: w.admin,
      roles: { creditsAuthority: key, houseOpener: none, voucherAuthority: none },
    }),
    team: await buildSetTeam({ cluster: "mainnet", admin: w.admin, team: [key] }),
    transfer: await buildTransferAdmin({ cluster: "mainnet", admin: w.admin, newAdmin: key }),
    cancel: await buildTransferAdmin({ cluster: "mainnet", admin: w.admin, newAdmin: none }),
  };
}

describe("R3 poster: the fifth account of the four role instructions is required", () => {
  test("the fifth account missing is NotEnoughAccountKeys on each of the four", async () => {
    const { w, poster } = await ledgerWorld();
    const four = await roleFour(w, poster.address);
    // The accept runs its pending-admin checks first: its own case is the next test.
    for (const ix of [four.roles, four.team, four.transfer, four.cancel]) {
      expect(ix.accounts?.length).toBe(4);
      keys(await send(w, [ix], { bare: true }));
    }
  });

  test("the poster as a role, a team key or the next admin is RoleOverlap", async () => {
    const { w, poster } = await ledgerWorld();
    const four = await roleFour(w, poster.address);
    for (const ix of [four.roles, four.team, four.transfer]) expectError(await send(w, [ix]), "RoleOverlap");
    // Any other key passes with the account (a distinct key for each: a role and a team key are apart), and so does a cancelling transfer.
    const [a, b, c] = [await generateKeyPairSigner(), await generateKeyPairSigner(), await generateKeyPairSigner()];
    expectOk(await send(w, [(await roleFour(w, a.address)).roles]));
    expectOk(await send(w, [(await roleFour(w, b.address)).team]));
    const last = await roleFour(w, c.address);
    expectOk(await send(w, [last.transfer]));
    expectOk(await send(w, [last.cancel]));
  });

  test("the accept refuses a poster too, and a stranger's account in the slot is PdaMismatch", async () => {
    const { w } = await ledgerWorld();
    const next = await generateKeyPairSigner();
    expectOk(await send(w, [await buildTransferAdmin({ cluster: "mainnet", admin: w.admin, newAdmin: next.address })]));
    // `admin_set_ledger` refuses the pending admin as the poster, so write it into LedgerRules directly.
    const rules = await P.ledgerRulesPda();
    const account = w.client.svm.getAccount(rules);
    if (!account.exists) throw new Error("no LedgerRules");
    const data = new Uint8Array(account.data);
    data.set(encode(LEDGER_RULES, { ...decode(LEDGER_RULES, data), ledger_poster: next.address }), 0);
    w.client.svm.setAccount({
      address: rules,
      data,
      executable: false,
      lamports: account.lamports,
      programAddress: P.PROGRAM_ID,
      space: BigInt(data.length),
    });
    const accept = await buildAcceptAdmin({ cluster: "mainnet", newAdmin: next });
    keys(await send(w, [accept], { bare: true }));
    expectError(await send(w, [accept]), "RoleOverlap");
    const wrong: Instruction = { ...accept, accounts: [...(accept.accounts ?? []), ro(w.admin.address)] };
    expectError(await send(w, [wrong], { bare: true }), "PdaMismatch");
  });
});

/** `user_join_campaign` as the SDK builds it (the IDL's eleven accounts), for `who`. */
async function userIx(w: World, who: Signer, campaign: Address) {
  return buildJoinCampaign({
    baker: who,
    campaign,
    metricAccount: readCampaign(w, campaign).metric_account as Address,
    side: P.Side.Yes,
    amount: P.SOL,
    minReturnBps: 0,
    expectedEntryTotal: 0n,
    joinIndex: await nextJoinIndex(w, campaign, who.address),
    maxTurboLamports: 0n,
  });
}

/** An R3 campaign (question 112) open for joins, and the four joins as `who` would send them. */
async function campaignOf(w: UsdcWorld) {
  const o = await openLedger(w, ask(112, w, []));
  expectOk(o.sent);
  const joins = async (who: Signer): Promise<[string, Instruction][]> => [
    ["user_join_campaign", await userIx(w, who, o.campaign)],
    ["sponsor_join_campaign", await sealedEntryIx(w, who, o.campaign, { side: P.Side.Yes })],
    ["seeder_join_campaign", await seederIx(w, who, o.campaign, 50n)],
    ["user_join_with_voucher", await spendIx(w, who, o.campaign)],
  ];
  return { o, joins };
}

describe("R3 poster: barred from joining an R3 campaign", () => {
  test("each of the four joins refuses the poster, and without LedgerRules each is NotEnoughAccountKeys", async () => {
    const { w, poster } = await ledgerWorld();
    const { joins } = await campaignOf(w);
    fund(w, poster);
    for (const [name, ix] of await joins(poster)) {
      expect(ix.accounts?.length, name).toBeGreaterThanOrEqual(11);
      keys(await send(w, [ix], { bare: true }));
      expectError(await send(w, [ix]), "OperatorCannotJoin");
    }
  });

  test("another wallet joins; a stranger's account in the slot is PdaMismatch; the key joins once it is no longer the poster", async () => {
    const { w, poster } = await ledgerWorld();
    const { o } = await campaignOf(w);
    const baker = await generateKeyPairSigner();
    fund(w, baker);
    fund(w, poster);
    expectOk(await join(w, baker, o.campaign, { side: P.Side.Yes, amount: P.SOL }));
    const ix = await userIx(w, baker, o.campaign);
    const wrong: Instruction = { ...ix, accounts: [...(ix.accounts ?? []), ro(w.admin.address)] };
    expectError(await send(w, [wrong], { bare: true }), "PdaMismatch");
    // The bar reads the poster as stored: unset (a zero poster), the same key joins.
    expectError(await join(w, poster, o.campaign, { side: P.Side.No, amount: P.SOL }), "OperatorCannotJoin");
    expectOk(await send(w, [await adminSetLedgerIx(w.admin, none)]));
    expectOk(await join(w, poster, o.campaign, { side: P.Side.No, amount: P.SOL }));
  });

  test("a campaign that is not R3 takes no extra account, and the poster joins it", async () => {
    const { w, poster } = await ledgerWorld();
    // A price duel (SOL against ETH) on the house's opening: a kind 19 campaign whose Cake carries no ledger flag.
    const duel: CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: Source.PythPrice, group: 0, feed: "SOL" },
        { source: Source.PythPrice, group: 1, feed: "ETH" },
      ],
      deadlineAt: onGrid(now(w.client) + 7n * P.DAY),
    };
    const o = await openCake(w, duel, "house");
    expectOk(o.sent);
    fund(w, poster);
    const ix = await userIx(w, poster, o.campaign);
    expect(ix.accounts?.length).toBe(11);
    expectOk(await send(w, [ix], { bare: true }));
  });
});
