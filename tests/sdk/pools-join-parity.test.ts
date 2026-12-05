/**
 * Purpose: `checkJoin` against `user_join_campaign` on the join lock and the operator rule of kinds 11 (`DammV2FeesAtLeast`), 13
 *          (`ClmmFeesAtLeast`) and 14 (`DbcGraduatedWithin`) (QUESTION-FORMATS-SPEC 1.0.6 sections 3.4, 6.1 and 7.9, rule 4), each
 *          case fed to both from the same LiteSVM world: a counter below the target and at it (`OutcomeKnowable`), a curve completed
 *          (kind 14's lock), a pool that no longer reads, and a house demonstration's operator keys, the house opener, the opening
 *          team key and the admin refused (`OperatorCannotJoin`) while anyone else joins. Pools are the REAL captured bytes, EDITED
 *          where a test says so. Kind 14's second lock (the window over) is the SDK's own test: entries close first. Needs the SBF
 *          build (the devnet one). Filter: `bun test tests/ -t "kinds 11, 13 and 14 in the join mirror"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import {
  checkJoin,
  decodeCampaign,
  decodeGlobalConfig,
  errorName,
  outcomeKnowable,
  type FetchedAccount,
} from "@brot/sdk/read";

import type { BrotErrorName } from "../brot/errors";
import { join } from "../brot/flows";
import * as P from "../brot/program";
import { poolsWorld, REAL, setPools, windowDeadline, type PoolsWorld } from "../brot/questions-pools-kit";
import { openedPool } from "../brot/questions-pools-open";
import { fundedWallet, now, setTime } from "../brot/setup";

const K = P.ReaderKind;
const WINDOW = 3_600n;
/** The three kinds of Sprint 53 this file holds (the kit's `OPEN_KINDS` has grown with Sprint 54's kinds, which ./house-join-parity.test.ts holds). */
const OPEN_KINDS = [K.DammV2FeesAtLeast, K.ClmmFeesAtLeast, K.DbcGraduatedWithin] as const;
const targets: Record<number, bigint> = {
  [K.DammV2FeesAtLeast]: REAL.dammProtocolA + 17n * P.SOL,
  [K.ClmmFeesAtLeast]: REAL.clmmFees0 + 300n * P.SOL,
  [K.DbcGraduatedWithin]: WINDOW,
};
const raw = (w: PoolsWorld, at: Address): FetchedAccount | null => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { address: at, owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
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

/** An opening of `kind`; `more` moves the target (a question is asked once), a minute of window for kind 14. */
const open = (w: PoolsWorld, kind: number, operators?: Address[], more = 0n) => {
  const target = targets[kind]! + (kind === K.DbcGraduatedWithin ? 60n : 1n) * more;
  const deadlineAt = kind === K.DbcGraduatedWithin ? windowDeadline(w, target) : now(w.client) + 7n * P.DAY;
  return openedPool(w, { kind, target, deadlineAt, operators });
};

describe("kinds 11, 13 and 14 in the join mirror", () => {
  test("the lock: a counter below the target joins, at the target it is OutcomeKnowable; a pool that stopped reading is its reader's refusal", async () => {
    const w = await poolsWorld();
    const [damm, clmm] = [await open(w, K.DammV2FeesAtLeast), await open(w, K.ClmmFeesAtLeast)];
    const who = () => fundedWallet(w);
    await parity(w, await who(), damm.campaign, "accepted");
    await parity(w, await who(), clmm.campaign, "accepted");
    setPools(w, { damm: targets[K.DammV2FeesAtLeast]! - 1n, clmm: targets[K.ClmmFeesAtLeast]! - 1n });
    await parity(w, await who(), damm.campaign, "accepted");
    await parity(w, await who(), clmm.campaign, "accepted");
    setPools(w, { damm: targets[K.DammV2FeesAtLeast]!, clmm: targets[K.ClmmFeesAtLeast]! });
    await parity(w, await who(), damm.campaign, "OutcomeKnowable");
    await parity(w, await who(), clmm.campaign, "OutcomeKnowable");
    // The join reads the value as resolution does: a mode that books no SOL fee is no join refusal (that is the opening's row).
    setPools(w, { damm: 0n, dammMode: 1 });
    await parity(w, await who(), damm.campaign, "accepted");
  });

  test("kind 14's lock: the curve completed; a launch that reads as a slot or a window out of bounds is the reader's refusal", async () => {
    const w = await poolsWorld();
    const o = await open(w, K.DbcGraduatedWithin);
    await parity(w, await fundedWallet(w), o.campaign, "accepted");
    setPools(w, { dbc: { launch: w.launch, graduatedAt: w.launch + 60n } });
    await parity(w, await fundedWallet(w), o.campaign, "OutcomeKnowable");
    setPools(w, { dbc: { launch: w.launch } });
    await parity(w, await fundedWallet(w), o.campaign, "accepted");
    setPools(w, { dbc: { launch: 400_000_000n } });
    await parity(w, await fundedWallet(w), o.campaign, "ReaderBadLayout");
  });

  test("kind 14's second lock, the window over, is the SDK's (a join after the end is refused at the entry close first)", async () => {
    const w = await poolsWorld();
    const o = await open(w, K.DbcGraduatedWithin);
    const c = decodeCampaign(raw(w, o.campaign)!);
    const metric = raw(w, c.metricAccount as Address)!;
    const at = (unixTimestamp: bigint) => ({ unixTimestamp, slot: 1n, epoch: 0n });
    const end = w.launch + WINDOW;
    expect(outcomeKnowable(c, metric, at(end))).toBe(false);
    expect(outcomeKnowable(c, metric, at(end + 1n))).toBe(true);
    setTime(w.client, end + 1n);
    await parity(w, await fundedWallet(w), o.campaign, "EntriesClosed");
  });

  for (const kind of OPEN_KINDS) {
    test(`kind ${kind}: a house demonstration refuses its operators, the house opener, the team and the admin; anyone else joins`, async () => {
      const w = await poolsWorld();
      const [op1, op2] = [await fundedWallet(w), await fundedWallet(w)];
      const o = await open(w, kind, [op1.address, op2.address]);
      for (const who of [op1, op2, w.opener, w.team, w.admin]) await parity(w, who, o.campaign, "OperatorCannotJoin");
      await parity(w, await fundedWallet(w), o.campaign, "accepted");
      // One key named: the second slot is zero and names nobody. A campaign that names none still refuses the house's own keys.
      const one = await open(w, kind === K.ClmmFeesAtLeast ? K.DammV2FeesAtLeast : K.ClmmFeesAtLeast, [op1.address]);
      await parity(w, op1, one.campaign, "OperatorCannotJoin");
      await parity(w, op2, one.campaign, "accepted");
      const none = await open(w, kind, undefined, 1n);
      await parity(w, w.opener, none.campaign, "OperatorCannotJoin");
      await parity(w, op1, none.campaign, "accepted");
    });
  }
});
