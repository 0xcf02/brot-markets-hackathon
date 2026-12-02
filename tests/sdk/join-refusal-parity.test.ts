/**
 * Purpose: the reader's own refusal at a JOIN for kinds 11 (`DammV2FeesAtLeast`), 12 (`AmmLockedLpAtLeast`), 13 (`ClmmFeesAtLeast`), 17
 *          (`KaminoVaultFeesAtLeast`) and 18 (`HubBurnedAtLeast`), on both sides (Sprint 54 differential L2): the metric account the campaign
 *          locked at its opening stops reading, and `checkJoin` says what `user_join_campaign` says: another owner is `ReaderWrongOwner`, a
 *          size that is not the kind's or a discriminator that is not its own is `ReaderBadLayout`, and the account restored joins again.
 *          Before this the refusal was asserted on the SDK alone (`validate-retired.test.ts`). Each case is fed to both from the same
 *          LiteSVM world. Needs the SBF build with lane qp-b's readers. Filter: `bun test tests/ -t "stops reading at a join"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw, fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { checkJoin, decodeCampaign, decodeGlobalConfig, errorName, type FetchedAccount } from "@brot/sdk/read";

import type { BrotErrorName } from "../brot/errors";
import { join } from "../brot/flows";
import * as P from "../brot/program";
import { houseWorld, HOUSE_METRIC, realValues, setHouse } from "../brot/questions-house-kit";
import { poolsWorld, REAL, type PoolsWorld } from "../brot/questions-pools-kit";
import { openedPool } from "../brot/questions-pools-open";
import { setRawAccount } from "../brot/readers";
import { fundedWallet, now } from "../brot/setup";

const K = P.ReaderKind;
const HOUSE = realValues();
const raw = (w: PoolsWorld, at: Address): FetchedAccount | null => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { address: at, owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
};

/** The SDK's `checkJoin` and the program's join, from the same world, expected to say `expected` both. */
async function parity(w: PoolsWorld, campaign: Address, expected: BrotErrorName | "accepted") {
  const baker = await fundedWallet(w);
  const c = decodeCampaign(raw(w, campaign)!);
  const clock = w.client.svm.getClock();
  const sdk = checkJoin({
    campaign: c,
    config: decodeGlobalConfig(raw(w, await P.configPda())!),
    entry: null,
    metric: raw(w, c.metricAccount as Address)!,
    chain: { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch },
    side: P.Side.Yes,
    amount: P.SOL,
    baker: baker.address,
  });
  const sent = await join(w, baker, campaign, { side: P.Side.Yes, amount: P.SOL });
  const program = sent.ok ? "accepted" : (errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  expect({ program, sdk: sdk.ok ? "accepted" : sdk.refusal.errorName }).toEqual({ program: expected, sdk: expected });
}

/** The campaign's metric account stops reading in each way, and reads again. */
async function stopsReading(w: PoolsWorld, campaign: Address) {
  const metric = decodeCampaign(raw(w, campaign)!).metricAccount as Address;
  const held = w.client.svm.getAccount(metric);
  if (!held.exists) throw new Error("the campaign's metric account is not in the world");
  const [bytes, owner] = [new Uint8Array(held.data), held.programAddress as Address];
  await parity(w, campaign, "accepted");
  setRawAccount(w.client, metric, bytes, P.SYSTEM_PROGRAM_ID as Address);
  await parity(w, campaign, "ReaderWrongOwner");
  const flipped = bytes.slice();
  flipped[0] ^= 1;
  for (const copy of [bytes.slice(0, bytes.length - 8), Uint8Array.from([...bytes, 0, 0, 0, 0, 0, 0, 0, 0]), flipped]) {
    setRawAccount(w.client, metric, copy, owner);
    await parity(w, campaign, "ReaderBadLayout");
  }
  setRawAccount(w.client, metric, bytes, owner);
  await parity(w, campaign, "accepted");
}

describe("a metric account that stops reading at a join, kinds 11, 12, 13, 17 and 18", () => {
  test("kinds 11 and 13", async () => {
    const w = await poolsWorld();
    const deadlineAt = now(w.client) + 7n * P.DAY;
    const damm = await openedPool(w, {
      kind: K.DammV2FeesAtLeast,
      target: REAL.dammProtocolA + 17n * P.SOL,
      deadlineAt,
    });
    const clmm = await openedPool(w, { kind: K.ClmmFeesAtLeast, target: REAL.clmmFees0 + 300n * P.SOL, deadlineAt });
    await stopsReading(w, damm.campaign);
    await stopsReading(w, clmm.campaign);
  });

  test("kinds 12, 17 and 18", async () => {
    const w = await houseWorld();
    setHouse(w, { vault: { perf: 1_000n } });
    const deadlineAt = now(w.client) + 7n * P.DAY;
    const targets: [number, bigint][] = [
      [K.AmmLockedLpAtLeast, HOUSE.locked * 2n],
      [K.KaminoVaultFeesAtLeast, 1_100n],
      [K.HubBurnedAtLeast, HOUSE.burned * 2n],
    ];
    for (const [kind, target] of targets) {
      const o = await openedPool(w, {
        kind,
        target,
        deadlineAt: deadlineAt + BigInt(kind),
        metric: HOUSE_METRIC[kind],
      });
      await stopsReading(w, o.campaign);
    }
  });
});
