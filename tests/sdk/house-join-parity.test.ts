/**
 * Purpose: `checkJoin` against `user_join_campaign` on the join lock and the operator rule of kinds 12 (`AmmLockedLpAtLeast`), 15 (`PepperGraduated`), 17
 *          (`KaminoVaultFeesAtLeast`) and 18 (`HubBurnedAtLeast`) (QUESTION-FORMATS-SPEC 1.0.8 sections 3.4, 6.1 and 7.9, rule 4), each
 *          case fed to both from the same LiteSVM world: a curve still bonding joins, a full or graduated one is `OutcomeKnowable`; a
 *          counter below the target joins, at it is `OutcomeKnowable`; an account that no longer reads is its reader's refusal; and a
 *          house demonstration's operator keys, the house opener, the team and the admin are refused (`OperatorCannotJoin`) while
 *          anyone else joins. Accounts are the REAL captured ones, EDITED where a test says so. Needs the SBF build with lane qp-b's
 *          readers. Filter: `bun test tests/ -t "in the join mirror"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { describe, test, expect } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { checkJoin, decodeCampaign, decodeGlobalConfig, errorName, type FetchedAccount } from "@brot/sdk/read";

import type { BrotErrorName } from "../brot/errors";
import { join } from "../brot/flows";
import * as P from "../brot/program";
import { BURN, houseWorld, HOUSE_METRIC, PEPPER, realValues, setHouse } from "../brot/questions-house-kit";
import type { PoolsWorld } from "../brot/questions-pools-kit";
import { openedPool } from "../brot/questions-pools-open";
import { fundedWallet, now } from "../brot/setup";

const K = P.ReaderKind;
const REAL = realValues();
const raw = (w: PoolsWorld, at: Address): FetchedAccount | null => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { address: at, owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
};
const TARGET: Record<number, bigint> = {
  [K.AmmLockedLpAtLeast]: REAL.locked * 2n,
  [K.PepperGraduated]: REAL.pepperSeed,
  [K.KaminoVaultFeesAtLeast]: 1_100n,
  [K.HubBurnedAtLeast]: REAL.burned * 2n,
};

/** The campaign's state as both sides read it now: the SDK's `checkJoin` for `baker`, then the program's join. */
async function parity(w: PoolsWorld, baker: KeyPairSigner, campaign: Address, expected: BrotErrorName | "accepted") {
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

/** An opening of `kind` by the house; `more` moves the target (a question is asked once). */
const open = (w: PoolsWorld, kind: number, operators?: Address[], more = 0n) => {
  setHouse(w, { vault: { perf: 1_000n } });
  const target = kind === K.PepperGraduated ? TARGET[kind]! : TARGET[kind]! + more;
  const deadlineAt = now(w.client) + 7n * P.DAY + (kind === K.PepperGraduated ? more * 3_600n : 0n);
  return openedPool(w, { kind, target, deadlineAt, operators, metric: HOUSE_METRIC[kind] });
};

describe("kinds 12, 15, 17 and 18 in the join mirror", () => {
  test("kind 15's lock: bonding joins, full (Graduating) or Graduated is OutcomeKnowable, an account that stopped reading is the reader's refusal", async () => {
    const w = await houseWorld();
    const o = await open(w, K.PepperGraduated);
    await parity(w, await fundedWallet(w), o.campaign, "accepted");
    setHouse(w, { curve: { phase: 1, real: REAL.pepperSeed } });
    await parity(w, await fundedWallet(w), o.campaign, "OutcomeKnowable");
    setHouse(w, { curve: { phase: 2, stamp: 1_700_000_000n } });
    await parity(w, await fundedWallet(w), o.campaign, "OutcomeKnowable");
    setHouse(w, { curve: { phase: 3 } });
    await parity(w, await fundedWallet(w), o.campaign, "ReaderBadLayout");
    setHouse(w, {});
    await parity(w, await fundedWallet(w), o.campaign, "accepted");
    // A paused curve is no lock: only the opening refuses it.
    setHouse(w, { curve: { paused: 1 } });
    await parity(w, await fundedWallet(w), o.campaign, "accepted");
  });

  test("kinds 12, 17 and 18's lock: a counter below the target joins, at it OutcomeKnowable; a vault that stopped charging is no join refusal", async () => {
    const w = await houseWorld();
    const [vault, hub] = [await open(w, K.KaminoVaultFeesAtLeast), await open(w, K.HubBurnedAtLeast)];
    const who = () => fundedWallet(w);
    await parity(w, await who(), vault.campaign, "accepted");
    await parity(w, await who(), hub.campaign, "accepted");
    const lp = await open(w, K.AmmLockedLpAtLeast);
    await parity(w, await who(), lp.campaign, "accepted");
    setHouse(w, {
      vault: { perf: 1_099n },
      burned: TARGET[K.HubBurnedAtLeast]! - 1n,
      locked: TARGET[K.AmmLockedLpAtLeast]! - 1n,
    });
    await parity(w, await who(), vault.campaign, "accepted");
    await parity(w, await who(), hub.campaign, "accepted");
    await parity(w, await who(), lp.campaign, "accepted");
    setHouse(w, {
      vault: { perf: 1_100n },
      burned: TARGET[K.HubBurnedAtLeast]!,
      locked: TARGET[K.AmmLockedLpAtLeast]!,
    });
    await parity(w, await who(), vault.campaign, "OutcomeKnowable");
    await parity(w, await who(), hub.campaign, "OutcomeKnowable");
    await parity(w, await who(), lp.campaign, "OutcomeKnowable");
    // The join reads the value as resolution does: a fee switched to zero is the opening's row, not the join's.
    setHouse(w, { vault: { bps: 0n, perf: 0n } });
    await parity(w, await who(), vault.campaign, "accepted");
    expect([PEPPER, BURN].length).toBe(2);
  });

  for (const kind of [K.AmmLockedLpAtLeast, K.PepperGraduated, K.KaminoVaultFeesAtLeast, K.HubBurnedAtLeast]) {
    test(`kind ${kind}: a house demonstration refuses its operators, the house opener, the team and the admin; anyone else joins`, async () => {
      const w = await houseWorld();
      const [op1, op2] = [await fundedWallet(w), await fundedWallet(w)];
      const o = await open(w, kind, [op1.address, op2.address]);
      for (const who of [op1, op2, w.opener, w.team, w.admin]) await parity(w, who, o.campaign, "OperatorCannotJoin");
      await parity(w, await fundedWallet(w), o.campaign, "accepted");
      // No key named: the house's own keys are still refused, the others join.
      const none = await open(w, kind, undefined, 1n);
      await parity(w, w.opener, none.campaign, "OperatorCannotJoin");
      await parity(w, op1, none.campaign, "accepted");
    });
  }
});
