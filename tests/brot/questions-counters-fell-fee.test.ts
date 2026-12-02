/**
 * Purpose: where a SEALED entry's fee goes when a house counter duel voids (the Sprint 54 train's delta red team, M1; D54-13 [FD 2026-12-02]:
 *          it goes back to who paid it). A counter that fell and was recorded voids `UnreadableAccount`, which is a house failure on a house
 *          Cake since this round (`void_class.rs`); nobody recording inside the grace voids `MissedWindow`, a house failure by the table.
 *          Both rows run the whole settlement (entries, the sealed fee, the prize, the fee, the close) and assert the lamports: the sponsor
 *          is whole in both, and what the two voids pay the bakers, the opener and Brot's fee vault is the same, so the reclassification
 *          moved the sealed fee and nothing else. Needs the SBF build. Filter: `bun test tests/ -t "D54-13"`.
 * Version: 0.2.0 (D54-13: the fee returns; 0.1.0 pinned it with Brot)
 * Sprint:  54 (the train's fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import {
  buildCloseCampaign,
  buildCollectFee,
  buildResolveCampaign,
  buildSettleEntry,
  buildSettlePrize,
} from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, later, openCake } from "./questions-cake-flow";
import { Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { bake } from "./questions-clock-settle";
import { addresses, counterWorld, OPERATORS, setDamm, WSOL } from "./questions-counters-kit";
import { readSealedFee, sealedEntry, settleSealedFee } from "./sealed-support";
import { balance, expectOk, fundedWallet, now, send } from "./setup";
import { tallyAndFinalize } from "./vouchers";

const WEEK = 7n * 86_400n;

/** The house's duel of two DAMM v2 pools, one baker a side and a sponsor's sealed entry of US$500 on YES; then the record or silence. */
async function sealedDuel(record: boolean) {
  const w = await counterWorld();
  const [a, b] = await addresses(2);
  setDamm(w, a!, { lpA: 1_000n });
  setDamm(w, b!, { lpA: 2_000n });
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.DammV2Fees, field: 0, group: 0, pool: a },
      { source: Source.DammV2Fees, field: 0, group: 1, pool: b },
    ],
    deadlineAt: onGrid(now(w.client) + WEEK),
    mint: WSOL,
    operators: OPERATORS,
  };
  const o = await openCake(w, ask, "house");
  expectOk(o.sent);
  const baked = await bake(w, o.campaign, false);
  const sponsor = await fundedWallet(w, 1_000n);
  const before = balance(w, sponsor.address);
  expectOk(await sealedEntry(w, sponsor, o.campaign, { side: P.Side.Yes }));
  const paidIn = before - balance(w, sponsor.address);
  const stored = await readSealedFee(w, o.campaign, sponsor.address);
  if (record) {
    later(w, ask.deadlineAt + 10n - now(w.client));
    setDamm(w, b!, { lpA: 1_999n }); // B fell by one: nobody earned a thing
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, [a!, b!])]));
  } else {
    later(w, ask.deadlineAt + 301n - now(w.client)); // the 300 s grace lapsed with no record
  }
  expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
  expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
  await tallyAndFinalize(w, o.campaign, [...baked.bakers.map((x) => x.address), sponsor.address]);
  const vault = await P.feeVaultPda();
  const k = readCampaign(w, o.campaign);
  const creator = k.creator as Address;
  const start = { opener: balance(w, creator), vault: balance(w, vault) };
  const at = { sponsor: balance(w, sponsor.address), vault: balance(w, vault) };
  expectOk(await send(w, [await buildSettleEntry({ campaign: o.campaign, baker: sponsor.address })]));
  const mid = { sponsor: balance(w, sponsor.address), vault: balance(w, vault) };
  expectOk(await settleSealedFee(w, o.campaign, sponsor.address));
  const end = { sponsor: balance(w, sponsor.address), vault: balance(w, vault) };
  const paid: bigint[] = [];
  for (const baker of baked.bakers) {
    const held = balance(w, baker.address);
    expectOk(await send(w, [await buildSettleEntry({ campaign: o.campaign, baker: baker.address })]));
    paid.push(balance(w, baker.address) - held);
  }
  expectOk(await send(w, [await buildSettlePrize({ campaign: o.campaign, recipient: creator })]));
  expectOk(await send(w, [await buildCollectFee({ campaign: o.campaign })]));
  const rest = { rent: k.rent_payer as Address, question: k.question as Address };
  expectOk(
    await send(w, [await buildCloseCampaign({ campaign: o.campaign, rentPayer: rest.rent, question: rest.question })]),
  );
  return {
    cake: readCake(w, o.cake).void_reason,
    campaign: k.void_reason,
    stored: { fee: stored!.fee_lamports as bigint, entry: stored!.entry_lamports as bigint },
    paidIn,
    entryBack: mid.sponsor - at.sponsor,
    feeToSponsor: end.sponsor - mid.sponsor,
    feeToBrot: end.vault - mid.vault,
    // What the rest of the settlement paid: each baker, the opener (prize and rents) and the fee vault (collect_fee).
    others: { paid, opener: balance(w, creator) - start.opener, vault: balance(w, vault) - end.vault },
  };
}

describe("D54-13: a sealed entry's fee when a house counter duel voids", () => {
  const fee = 419_421_250n;
  test("a counter fell and was recorded (UnreadableAccount, a house failure on a house Cake): the fee goes back to the sponsor", async () => {
    const r = await sealedDuel(true);
    expect([r.cake, r.campaign]).toEqual([P.VoidReason.UnreadableAccount, P.VoidReason.UnreadableAccount]);
    expect(r.stored).toEqual({ fee, entry: 3_774_791_246n });
    expect(r.paidIn).toBe(4_200_114_576n);
    expect(r.entryBack).toBe(3_779_022_926n); // the entry and the rents the settlement returns
    expect(r.feeToBrot).toBe(0n);
    expect(r.feeToSponsor).toBe(fee + 1_670_400n); // the fee and the SealedFee account's rent
    expect(r.entryBack + r.feeToSponsor - r.paidIn).toBe(0n);
    console.log(
      "D54-13 others (fell)",
      JSON.stringify(r.others, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    );
  });

  test("nobody recorded inside the grace (MissedWindow, a house failure): the fee comes back, as it did", async () => {
    const r = await sealedDuel(false);
    expect([r.cake, r.campaign]).toEqual([P.VoidReason.MissedWindow, P.VoidReason.MissedWindow]);
    expect(r.stored).toEqual({ fee, entry: 3_774_791_246n });
    expect(r.entryBack).toBe(3_779_022_926n);
    expect(r.feeToBrot).toBe(0n);
    expect(r.feeToSponsor).toBe(fee + 1_670_400n);
    expect(r.entryBack + r.feeToSponsor - r.paidIn).toBe(0n);
    console.log(
      "D54-13 others (silence)",
      JSON.stringify(r.others, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    );
  });

  test("the two voids pay everyone else the same: the bakers, the opener and Brot's fee vault", async () => {
    const [fell, silent] = [await sealedDuel(true), await sealedDuel(false)];
    expect(fell.others).toEqual(silent.others);
  });
});
