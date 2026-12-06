/**
 * Purpose: the house demonstrations of the F1 reader kinds (QUESTION-FORMATS-SPEC 6.1 and 7.9) on the surfnet, in SOL and USDC: a
 *          HOUSE campaign (free, the house opener, two operator keys named in the opening) on a captured
 *          MAINNET account of the third-party program, written at its own address (the program is not on an offline surfnet), a
 *          counter "moved" by an edit of its bytes to the target, resolved YES before the deadline, reviewed and paid to the unit
 *          (a house campaign's share is Brot's). One run per kind: `26` stands for kind 11 and for 27, `31` kind 12, `28` kind 13,
 *          `41` kind 17, `49` kind 18. The LiteSVM reference is tests/brot/questions-pools.test.ts. Kind 15 (34) has only DEVNET bytes
 *          and is not run; kind 16 (40) is closed.
 * Version: 0.1.1 (Sprint 57, lane qw: the header says what holds today)
 * Sprint:  56 (lane qp, Part B)
 *
 *          The operators: the program refuses the house opener's, the team's, the admin's and the named operators' joins on a house
 *          demonstration (`OperatorCannotJoin`) and the LiteSVM tests prove it, but NO run here tries such a join: the two keys are only named.
 *          TODO (Sprint 57, rule 3, lane qp, not merged when this was written): the orchestrator adds the Surfpool run that tries a
 *          refused key's join, once rule 3 (which widens the refused keys to the role keys on every path) has merged.
 */
import { generateKeyPairSigner } from "@solana/kit";

import { Outcome, ReaderKind, Status, VoidReason } from "@brot/sdk/read";

import { expectOk, send } from "../../validator/rpc";
import { newCx, openKind, readCampaign, record, resolve, tallyAndFinalize, twoBakers } from "./campaign-flow";
import { contestAndReread, type Plan } from "./campaign-contest";
import { payAll } from "./campaign-pay";
import { putFixture } from "./pools";
import type { Scenario } from "./scenarios";
import { fresh } from "./prices";
import { advance, check, houseKindsOn, nowOf, SOL, switchOn, type QWorld } from "./world";

const RAYDIUM_CLMM_DEVNET = "devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH";
const HOUSE = 32;
const GAP = 10_000_000_000n;
const u64 =
  (v: bigint) =>
  (_: Uint8Array, view: DataView, at = 0) =>
    view.setBigUint64(at, v, true);

/** One kind's house question: the captured account, what it holds, how it is edited to reach the target. */
type Case = {
  kind: ReaderKind;
  source: number;
  fixture: string;
  owner?: string;
  real: bigint;
  delta: bigint;
  /** Writes the counter `value` (and anything the kind needs at every write). */
  edit: (data: Uint8Array, view: DataView, value: bigint) => void;
};
const CASES: Record<string, Case> = {
  "26": {
    ...{ kind: ReaderKind.DammV2FeesAtLeast, source: 6, fixture: "damm-sol-usdc", real: 461_079_529_385n },
    delta: 17n * SOL,
    edit: (_d, view, v) => u64(v)(_d, view, 600),
  },
  "31": {
    ...{
      kind: ReaderKind.AmmLockedLpAtLeast,
      source: 7,
      fixture: "house-amm-pool-mainnet",
      real: 203_087_396_202_328_546n,
    },
    delta: 10n ** 16n,
    edit: (_d, view, v) => u64(v)(_d, view, 395),
  },
  "28": {
    ...{ kind: ReaderKind.ClmmFeesAtLeast, source: 8, fixture: "pool-clmm-sol-usdc", real: 27_787_021_622_565n },
    ...{ owner: RAYDIUM_CLMM_DEVNET, delta: 30n * GAP },
    edit: (_d, view, v) => u64(v)(_d, view, 1032),
  },
  "41": {
    ...{ kind: ReaderKind.KaminoVaultFeesAtLeast, source: 11, fixture: "house-kamino-vault-mainnet-a", real: 5n * SOL },
    delta: 17n * SOL,
    edit: (_d, view, v) => {
      view.setBigUint64(256, 1_000n, true); // the captured vault charges no performance fee: its rate is EDITED, as the reader's own tests do
      const fixed = v << 60n;
      view.setBigUint64(58_512, fixed & 0xffff_ffff_ffff_ffffn, true);
      view.setBigUint64(58_520, fixed >> 64n, true);
    },
  },
  "49": {
    ...{
      kind: ReaderKind.HubBurnedAtLeast,
      source: 12,
      fixture: "house-hub-burnstate-mainnet",
      real: 260_455_857_009_602n,
    },
    delta: 10n ** 13n,
    edit: (_d, view, v) => u64(v)(_d, view, 40),
  },
};

export async function run(w: QWorld, usdc: boolean, q: string, end?: Plan) {
  const c = CASES[q]!;
  await switchOn(w, `kind ${c.kind} and its source`, {
    ...{ features: (usdc ? 256 : 0) | HOUSE, kinds: [c.kind], formats: [], publicKinds: [c.kind], sources: [c.source] },
  });
  await houseKindsOn(w, [c.kind]);
  const at = await putFixture(w, c.fixture, { owner: c.owner, mutate: (d, v) => c.edit(d, v, c.real) });
  await fresh(w);
  const cx = await newCx(w, usdc);
  const operators = [(await generateKeyPairSigner()).address, (await generateKeyPairSigner()).address];
  const target = c.real + c.delta;
  const deadlineAt = (((await nowOf(w)) + 7n * 86_400n) / 300n) * 300n;
  const opening = await openKind(cx, { kind: c.kind, metric: at, target, deadlineAt }, `question ${q}`, {
    house: true,
    operators,
  });
  expectOk(await opening.send(), `question ${q}: the house's opening`);
  const bakers = await twoBakers(cx, opening.campaign, at);
  record(cx, `question ${q}`, opening.campaign, [opening.creator.address, ...bakers.map((b) => b.address)]);
  await putFixture(w, c.fixture, { owner: c.owner, mutate: (d, v) => c.edit(d, v, target) });
  await fresh(w);
  expectOk(await resolve(cx, opening.campaign, at), `question ${q}: resolve_campaign`);
  const k = await readCampaign(cx, opening.campaign);
  check(
    k.status === Status.InReview && k.outcome === Outcome.Yes && k.voidReason === VoidReason.None,
    `question ${q}: YES, in review`,
  );
  if (end) {
    await advance(w, 61n);
    await contestAndReread(cx, opening.campaign, at, [], end);
  } else await tallyAndFinalize(cx);
  const paid = await payAll(cx, { outcome: "Yes" });
  return `house campaign on kind ${c.kind} reached its target, YES${end ? `, contested at stage ${end.stage}` : ""}; ${paid.parties} wallets paid as owed`;
}

export const houseRuns: Record<string, Scenario> = Object.fromEntries(
  Object.keys(CASES).map((q) => [q, (w: QWorld, u: boolean) => run(w, u, q)]),
);
