/**
 * Purpose: the questions today's kinds carry (kinds 0 to 5, 7 and 8; QUESTION-EXPANSION-INVENTORY section 5.1) on the surfnet, in SOL and
 *          USDC, one run per kind the inventory shows apart, a PAYING wallet's opening on a captured MAINNET account written at its own
 *          address (their programs are not on an offline surfnet), a baker on each side, the account edited to reach the target
 *          (or a fresh price over it), resolved YES, reviewed and paid to the unit. `4` is the price touch (kind 0; q-touch.ts runs it on other feeds, both directions; 5, 8, 11, 13, 14 and 15 to 17 are the same reader on another
 *          target and feed and are not run apart), `19` the supply burn (kind 1, mint WIF), `20`
 *          the locked liquidity of a DAMM v2 pool (kind 2), `21` and `75` the JitoSOL stake pool's total in an epoch (kind 3; 22 is a devnet pool, its bytes devnet-only, not run). Kind 4
 *          (23) answers 0 to epoch stake here and is Mollusk's (stake_at_least_mollusk.rs); 5, 7 and 8 are listed in MATRIX.md. The
 *          LiteSVM references are open-campaign-kinds.test.ts, readers-epoch.test.ts and the price readers' tests.
 * Version: 0.1.1 (Sprint 58, lane qw: fixtures resolve from the file, not the cwd; 0.1.0)
 * Sprint:  56 (lane qp, Part B); 58
 */
import { readFileSync } from "node:fs";

import { generateKeyPairSigner, type Address } from "@solana/kit";

import { Outcome, ReaderKind, Status, VoidReason } from "@brot/sdk/read";

import { expectOk, send } from "../../validator/rpc";
import { newCx, openKind, readCampaign, record, resolve, tallyAndFinalize, twoBakers, type Cx } from "./campaign-flow";
import { contestAndReread, type Plan } from "./campaign-contest";
import { payAll } from "./campaign-pay";
import { feedOf, fresh, LIVE, sponsoredOf, writeSponsored } from "./prices";
import { putFixture } from "./pools";
import type { Scenario } from "./scenarios";
import { fixturePath } from "../../validator/repo-path";
import { advance, check, houseKindsOn, nowOf, switchOn, travel, type QWorld } from "./world";

const u128At = (name: string, at: number) => {
  const view = new DataView(new Uint8Array(readFileSync(fixturePath(`${name}.bin`))).buffer);
  return view.getBigUint64(at, true) | (view.getBigUint64(at + 8, true) << 64n);
};
const u64At = (name: string, at: number) => u128At(name, at) & 0xffff_ffff_ffff_ffffn;
const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);
/** The captured layouts: a mint's supply, a DAMM v2 pool's permanent lock, a stake pool's last update and its two totals. */
const AT = { supply: 36, locked: 552, poolTotal: 258, poolEpoch: 274, poolSnapshot: 427 };

/** `house`: the HOUSE opens it (free, with an operator key named, as a demonstration of kinds 9 to 18 is); `curveConfig`: kinds 5 and 14's extra account. */
type Kind = { kind: ReaderKind; house?: boolean; sources?: number[] };

/** Opens `a` by a paying wallet, bakes both sides, then `reach` runs and the campaign resolves YES, is reviewed and paid. */
export async function yes(
  w: QWorld,
  usdc: boolean,
  label: string,
  kind: Kind,
  setup: (cx: Cx) => Promise<{
    ask: Parameters<typeof openKind>[1];
    open?: { curveConfig?: Address };
    reach: () => Promise<Address | void>;
  }>,
  end?: Plan,
) {
  const sections = kind.sources ? { formats: [], publicKinds: [kind.kind], sources: kind.sources } : {};
  await switchOn(w, label, { features: (usdc ? 256 : 0) | (kind.house ? 32 : 0), kinds: [kind.kind], ...sections });
  if (kind.house) await houseKindsOn(w, [kind.kind]);
  const cx = await newCx(w, usdc);
  const operators = kind.house && kind.kind >= 9 ? [(await generateKeyPairSigner()).address] : undefined;
  const { ask, reach, open } = await setup(cx);
  const opening = await openKind(cx, ask, label, { house: kind.house, operators, curveConfig: open?.curveConfig });
  expectOk(await opening.send(), `${label}: the opening`);
  const bakers = await twoBakers(cx, opening.campaign, ask.metric);
  record(cx, label, opening.campaign, [opening.creator.address, ...bakers.map((b) => b.address)]);
  // The proof is published seconds after the last join: a join in the proof's own second is late (its cut-off), which the snapshot would show.
  await advance(w, 5n);
  const proof = await reach();
  expectOk(await resolve(cx, opening.campaign, ask.metric, proof ?? undefined), `${label}: resolve_campaign`);
  const c = await readCampaign(cx, opening.campaign);
  check(
    c.status === Status.InReview && c.outcome === Outcome.Yes && c.voidReason === VoidReason.None,
    `${label}: YES, in review`,
  );
  // A YES proof's cut-off is final 60 s past its minute: the late joins are read after that.
  await advance(w, 61n);
  // A contest (stage 1: the re-read of the same account proves YES again; `void`: the admin's decision at stage 2) or the window.
  if (end) await contestAndReread(cx, opening.campaign, ask.metric, [], end);
  else await tallyAndFinalize(cx);
  const voided = end?.void === true;
  const paid = await payAll(
    cx,
    voided ? { outcome: "Void", voidReason: VoidReason.TeamOutsideCause } : { outcome: "Yes" },
  );
  return `kind ${kind.kind} ${voided ? "VOID by the admin" : end ? `YES, contested at stage ${end.stage}` : "YES"}; ${paid.parties} wallets paid as owed`;
}

/** Question 4: SOL touches a price 2% above the capture's (kind 0, the sponsored SOL/USD account, mainnet bytes). */
const q4: Scenario = (w, usdc) =>
  yes(w, usdc, "question 4", { kind: ReaderKind.PriceTouch }, async (cx) => {
    await fresh(cx.w);
    const target = (LIVE.SOL! * 102n) / 100n;
    const metric = await sponsoredOf("SOL");
    const deadlineAt = onGrid((await nowOf(w)) + 7n * 86_400n);
    const feedId = Uint8Array.from(Buffer.from(feedOf("SOL").hex, "hex"));
    return {
      ask: { kind: ReaderKind.PriceTouch, metric, target, deadlineAt, feedId },
      reach: async () =>
        writeSponsored(w, "SOL", { price: target + target / 100n, conf: 1n, publishTime: await nowOf(w) }),
    };
  });

/** Question 19: a mint (WIF's, authority revoked) burns down to half its supply (kind 1). */
const q19: Scenario = (w, usdc) =>
  yes(w, usdc, "question 19", { kind: ReaderKind.SupplyAtMost }, async () => {
    const supply = u64At("mint-wif", AT.supply);
    const target = supply / 2n;
    const metric = await putFixture(w, "mint-wif");
    const deadlineAt = onGrid((await nowOf(w)) + 7n * 86_400n);
    const reach = () =>
      putFixture(w, "mint-wif", { mutate: (_d, v) => v.setBigUint64(AT.supply, target, true) }).then(() => {});
    return { ask: { kind: ReaderKind.SupplyAtMost, metric, target, deadlineAt }, reach };
  });

/** Question 20: a DAMM v2 pool's locked liquidity rises 2% (kind 2, the captured `damm-ft8fd9`). */
const q20: Scenario = (w, usdc) =>
  yes(w, usdc, "question 20", { kind: ReaderKind.DammV2LockedAtLeast }, async () => {
    const target = (u128At("damm-ft8fd9", AT.locked) * 102n) / 100n;
    const metric = await putFixture(w, "damm-ft8fd9");
    const deadlineAt = onGrid((await nowOf(w)) + 7n * 86_400n);
    const reach = () =>
      putFixture(w, "damm-ft8fd9", {
        mutate: (_d, v) => {
          v.setBigUint64(AT.locked, target & 0xffff_ffff_ffff_ffffn, true);
          v.setBigUint64(AT.locked + 8, target >> 64n, true);
        },
      }).then(() => {});
    return { ask: { kind: ReaderKind.DammV2LockedAtLeast, metric, target, deadlineAt }, reach };
  });

/** Question 21: the JitoSOL pool holds 2% more than its higher total in epoch E (kind 3): the pool's update of E is a write. */
export const jito =
  (q: string, end?: Plan): Scenario =>
  (w, usdc) =>
    yes(
      w,
      usdc,
      `question ${q}`,
      { kind: ReaderKind.StakePoolTvlAtLeast },
      async () => {
        // The kind reads the pool's epoch, not the Clock's epoch start: no pin (its opening check uses the slowest pace, 500 ms a slot).
        const c = await travel(w, { slot: 523_000_000n });
        const high = [u64At("stakepool-jitosol", AT.poolTotal), u64At("stakepool-jitosol", AT.poolSnapshot)].reduce(
          (a, b) => (a > b ? a : b),
        );
        const goal = high + high / 50n;
        const epoch = c.epoch + 1n;
        const write = (updated: bigint, snapshot?: bigint) =>
          putFixture(w, "stakepool-jitosol", {
            mutate: (_d, v) => {
              v.setBigUint64(AT.poolEpoch, updated, true);
              if (snapshot !== undefined) v.setBigUint64(AT.poolSnapshot, snapshot, true);
            },
          });
        const metric = await write(c.epoch);
        await fresh(w);
        const deadlineAt = onGrid((await nowOf(w)) + 7n * 86_400n);
        const reach = async () => {
          await travel(w, { slot: epoch * 432_000n + 100_000n });
          await write(epoch, goal);
          await fresh(w);
        };
        return { ask: { kind: ReaderKind.StakePoolTvlAtLeast, metric, target: goal, deadlineAt, epoch }, reach };
      },
      end,
    );

export const kindRuns: Record<string, Scenario> = { "4": q4, "19": q19, "20": q20, "21": jito("21"), "75": jito("75") };
