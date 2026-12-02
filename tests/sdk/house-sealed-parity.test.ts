/**
 * Purpose: `checkSealedEntry` against `sponsor_join_campaign` on a house demonstration's operators (Sprint 54, red team L1): the
 *          sealed entry is a join like the others, so `operators_cannot_join` refuses the house opener, the team, the admin and
 *          the two keys the opening named (`OperatorCannotJoin`) at the same step, after the join lock and before the pause, and
 *          the SDK's preview said "accepted" before this fix. Each case fed to both from the same LiteSVM world (kinds 15 and 17, the
 *          accounts real and edited). Also the order of two refusals at once: a locked campaign says `OutcomeKnowable` to an
 *          operator, on the plain join (`checkJoin`) and on the sealed entry. Needs the SBF build with lane qp-b's readers.
 *          Filter: `bun test tests/ -t "the sealed entry of a house demonstration"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw, fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import {
  checkJoin,
  checkSealedEntry,
  decodeCampaign,
  decodeEntry,
  decodeGlobalConfig,
  errorName,
} from "@brot/sdk/read";

import { join } from "../brot/flows";
import * as P from "../brot/program";
import { houseWorld, HOUSE_METRIC, realValues, setHouse } from "../brot/questions-house-kit";
import type { PoolsWorld } from "../brot/questions-pools-kit";
import { openedPool } from "../brot/questions-pools-open";
import { entryTotal, sealedEntry } from "../brot/sealed-support";
import { fundedWallet, now } from "../brot/setup";

const K = P.ReaderKind;
const REAL = realValues();
const raw = (w: PoolsWorld, at: Address) => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
};
const fetched = (w: PoolsWorld, at: Address) => ({
  address: at,
  owner: P.SYSTEM_PROGRAM_ID as string,
  data: new Uint8Array(),
  ...raw(w, at),
});
const TARGET = { [K.PepperGraduated]: REAL.pepperSeed, [K.KaminoVaultFeesAtLeast]: 1_100n };

const open = (w: PoolsWorld, kind: keyof typeof TARGET, operators: Address[]) => {
  setHouse(w, { vault: { perf: 1_000n } });
  const deadlineAt = now(w.client) + 7n * P.DAY;
  return openedPool(w, { kind, target: TARGET[kind], deadlineAt, operators, metric: HOUSE_METRIC[kind] });
};

/** Both sides on a sealed entry by `sponsor`: what the SDK says, what the program does. */
async function sealed(w: PoolsWorld, sponsor: KeyPairSigner, campaign: Address) {
  const c = decodeCampaign(raw(w, campaign)!);
  const entry = raw(w, await P.entryPda(campaign, sponsor.address));
  const clock = w.client.svm.getClock();
  const sdk = checkSealedEntry({
    campaignAddress: campaign,
    campaign: c,
    config: decodeGlobalConfig(raw(w, await P.configPda())!),
    sponsor: sponsor.address,
    entry: entry && entry.data.length > 0 ? decodeEntry(entry) : null,
    sealedFee: raw(w, await P.sealedFeePda(campaign, sponsor.address)),
    metric: fetched(w, c.metricAccount as Address),
    solUsd: fetched(w, P.SOL_USD_ACCOUNT),
    chain: { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch },
    side: P.Side.Yes,
    entryUsd: 500n,
    maxLamports: 100n * P.SOL,
    expectedEntryTotal: await entryTotal(w, campaign, sponsor.address),
  });
  const sent = await sealedEntry(w, sponsor, campaign, { side: P.Side.Yes });
  const program = sent.ok ? "accepted" : (errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { program, sdk: sdk.ok ? "accepted" : sdk.refusal.errorName };
}

describe("the sealed entry of a house demonstration", () => {
  for (const kind of [K.PepperGraduated, K.KaminoVaultFeesAtLeast] as const) {
    test(`kind ${kind}: an operator, the house opener, the team and the admin are refused, as every join refuses them`, async () => {
      const w = await houseWorld();
      const [op1, op2] = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
      const o = await open(w, kind, [op1.address, op2.address]);
      for (const who of [op1, op2, w.opener, w.team, w.admin]) {
        expect(await sealed(w, who, o.campaign)).toEqual({ program: "OperatorCannotJoin", sdk: "OperatorCannotJoin" });
      }
      // Anyone else gets the same verdict from both sides, and it is not the operators' refusal.
      const stranger = await sealed(w, await fundedWallet(w, 1_000n), o.campaign);
      expect(stranger.sdk).toBe(stranger.program);
      expect(stranger.program).not.toBe("OperatorCannotJoin");
    });
  }

  test("a locked campaign says OutcomeKnowable to an operator first, on the plain join and on the sealed entry", async () => {
    const w = await houseWorld();
    const op = await fundedWallet(w, 1_000n);
    const o = await open(w, K.KaminoVaultFeesAtLeast, [op.address]);
    setHouse(w, { vault: { perf: 1_100n } });
    expect(await sealed(w, op, o.campaign)).toEqual({ program: "OutcomeKnowable", sdk: "OutcomeKnowable" });
    const c = decodeCampaign(raw(w, o.campaign)!);
    const clock = w.client.svm.getClock();
    const plain = checkJoin({
      campaign: c,
      config: decodeGlobalConfig(raw(w, await P.configPda())!),
      entry: null,
      metric: fetched(w, c.metricAccount as Address),
      chain: { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch },
      side: P.Side.Yes,
      amount: P.SOL,
      baker: op.address,
    });
    const sent = await join(w, op, o.campaign, { side: P.Side.Yes, amount: P.SOL });
    const program = sent.ok ? "accepted" : (errorName(sent.code ?? -1) ?? `code ${sent.code}`);
    expect({ program, sdk: plain.ok ? "accepted" : plain.refusal.errorName }).toEqual({
      program: "OutcomeKnowable",
      sdk: "OutcomeKnowable",
    });
  });
});
