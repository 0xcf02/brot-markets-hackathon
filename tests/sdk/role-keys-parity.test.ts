/**
 * Purpose: rule 3 in the SDK's previews against the program (Sprint 57, `role-keys.ts`): `checkJoin`, `checkSealedEntry` and `checkPotJoin`
 *          refuse each of the six key classes with the program's own error (`AdminCannotJoin` 6403 to `VoucherAuthorityCannotJoin` 6408),
 *          each case fed to both from the same LiteSVM world; a plain wallet is accepted by both; a preview with no `baker` makes no role-key
 *          check (the program decides, A-10). The seeder's, the voucher's and the Fornada's paths have no preview. Needs the SBF build.
 * Version: 0.1.0
 * Sprint:  57 (lane qp)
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
import { keyClasses } from "../brot/role-keys-kit";
import { entryTotal, sealedEntry } from "../brot/sealed-support";
import { fundedWallet } from "../brot/setup";
import { usdcWorld, type UsdcWorld } from "../brot/usdc-support";
import { opened } from "../brot/vouchers";
import { both, opened as openedPot } from "./pot-join-both";

const raw = (w: UsdcWorld, at: Address) => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
};
const fetched = (w: UsdcWorld, at: Address) => ({
  address: at,
  owner: P.SYSTEM_PROGRAM_ID as string,
  data: new Uint8Array(),
  ...raw(w, at),
});
const verdict = (v: { ok: boolean; refusal?: { errorName: string } }) => (v.ok ? "accepted" : v.refusal!.errorName);

/** The SDK's `checkJoin` and the program's join, from one world, for `baker` (left out of the preview when `omit`). */
async function plain(w: UsdcWorld, campaign: Address, baker: KeyPairSigner, omit = false) {
  const c = decodeCampaign(raw(w, campaign)!);
  const clock = w.client.svm.getClock();
  const sdk = checkJoin({
    campaign: c,
    config: decodeGlobalConfig(raw(w, await P.configPda())!),
    entry: null,
    metric: fetched(w, c.metricAccount as Address),
    chain: { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch },
    side: P.Side.Yes,
    amount: P.SOL,
    ...(omit ? {} : { baker: baker.address }),
  });
  const sent = await join(w, baker, campaign, { side: P.Side.Yes, amount: P.SOL });
  return { program: sent.ok ? "accepted" : (errorName(sent.code ?? -1) ?? `code ${sent.code}`), sdk: verdict(sdk) };
}

/** The SDK's `checkSealedEntry` and the program's sealed entry by `sponsor`. */
async function sealed(w: UsdcWorld, campaign: Address, sponsor: KeyPairSigner) {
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
  return { program: sent.ok ? "accepted" : (errorName(sent.code ?? -1) ?? `code ${sent.code}`), sdk: verdict(sdk) };
}

describe("rule 3 in the SDK's previews, against the program", () => {
  test("checkJoin and checkSealedEntry refuse each key class with the program's error; a plain wallet is accepted by both", async () => {
    const w = await usdcWorld();
    const classes = await keyClasses(w);
    const { campaign } = await opened(w);
    for (const { name, key, error } of classes) {
      expect(await plain(w, campaign, key), `${name}, checkJoin`).toEqual({ program: error, sdk: error });
      expect(await sealed(w, campaign, key), `${name}, checkSealedEntry`).toEqual({ program: error, sdk: error });
    }
    const wallet = await fundedWallet(w, 1_000n);
    expect(await plain(w, campaign, wallet)).toEqual({ program: "accepted", sdk: "accepted" });
    expect(await sealed(w, campaign, await fundedWallet(w, 1_000n))).toEqual({ program: "accepted", sdk: "accepted" });
  }, 120_000);

  test("a preview with no baker makes no role-key check: the SDK accepts, the program refuses", async () => {
    const w = await usdcWorld();
    const [admin] = await keyClasses(w);
    const { campaign } = await opened(w);
    expect(await plain(w, campaign, admin.key, true)).toEqual({ program: "AdminCannotJoin", sdk: "accepted" });
  }, 120_000);

  test("checkPotJoin refuses each key class with the program's error; a plain wallet is accepted by both", async () => {
    const { w, o } = await openedPot();
    const classes = await keyClasses(w);
    for (const { name, key, error } of classes) {
      expect(await both(w, o, key, 0, 2n * P.SOL), name).toEqual({ program: error, sdk: error });
    }
    const wallet = await fundedWallet(w, 1_000n);
    expect(await both(w, o, wallet, 0, 2n * P.SOL)).toEqual({ program: "accepted", sdk: "accepted" });
  }, 120_000);
});
