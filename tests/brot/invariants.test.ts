/**
 * Purpose: the randomized test of the money (Sprint 04, gate 1, X0.1): a fixed seed draws operations over
 *          the whole lifecycle, and I1 to I15, the campaign's record (X0.4) and every referral link are checked
 *          after each one against the reference model. Needs the program binary (target/deploy/brot_markets.so).
 *          `INVARIANT_SEED` and `INVARIANT_OPERATIONS` replay another seed or length without editing the file. Since
 *          Sprints 14 and 15 share a branch, the run carries both; the default seed must draw every kind of operation
 *          and reach each case of the sealed entry, and since Sprint 25 of the house and credit openings, the Levain
 *          credits and a team act on its own campaign (`MUST_REACH`: I7′, I10′, I12′, I14′, I18).
 * Version: 0.2.7 (2026-11-17: the default seed 0x5eed0001 for the 12-hour window; 0.2.6, Sprint 28: the Turbo, I16;
 *          0.2.5, Sprint 26: the added prizes, I3′ and I17, and the reclaim's destination; 0.2.4, Sprint 27: the
 *          vouchers and the seeders, I20 and I21, 5,000 operations; 0.2.3, Sprint 25: house campaigns and Levain
 *          credits; 0.2.2, Sprint 24: I19, the duplicate question and the creator's cancel; 0.2.1, Sprint 23's scaffold
 *          review; 0.2.0, Sprint 14: the contest, the re-read, the admin's decision, the lapse, the tally, the links; D2;
 *          Sprint 15: the sealed entry, its held fee, SOL sent by hand to a SealedFee, the close that waits for it)
 * Sprint:  04 (contract freeze, lane E); 14 (lane INV14); 15 (lane INV15, with Sprint 14 in one branch); 24; 25; 27; 28
 */
import { describe, expect, test } from "bun:test";

import { readConfig } from "./flows";
import { checkCampaign, checkWorld } from "./invariant-checks";
import { makeHarness, seededRandom, type Harness } from "./invariant-harness";
import { drawOp } from "./invariant-ops";
import { checkLinks } from "./invariant-referral";
import { runOp } from "./invariant-run";
import { windDown } from "./invariant-winddown";
import { chainView } from "./invariant-view";
import { balance } from "./setup";

/** The default seed, named in the report so a failure can be replayed: 0x0badc0de until 2026-11-17, whose 12-hour
 * review window changed its walk (from 7,000 to 13,000 operations it no longer drew `sponsorAdd SponsorAlreadyAdded`,
 * no invariant broken); 0x5eed0001 reaches every case at 7,000. */
export const DEFAULT_SEED = 0x5e_ed_00_01;
export const SEED = Number(process.env.INVARIANT_SEED ?? DEFAULT_SEED);
/**
 * The number of operations drawn from the seed: 1,200 until Sprint 14, 2,000 since, because a contest adds three steps
 * to a campaign's life and the fixed seed should take every exit from it (a same re-read once stage 1's 24 hours are
 * over, the team's escalation, the admin's confirm and void, the lapse) within one run; 5,000 since Sprint 27, whose
 * five kinds share the join band: the fixed seed then reaches every earlier case and each of theirs (at 3,000 and 4,000
 * it missed Sprint 25's `creditsClose RentPayerNotStored`, a rare draw); 7,000 since Sprint 35's fix round, whose
 * contests open whatever the tally (F-01): at 5,000 and 6,000 it missed `seederJoin SeederWindowClosed`. Two minutes.
 */
export const DEFAULT_OPERATIONS = 7_000;
export const OPERATIONS = Number(process.env.INVARIANT_OPERATIONS ?? DEFAULT_OPERATIONS);

/** Every kind of operation of both sprints' runs: the default seed draws each at least once. */
export const KINDS = [
  ...["openPaid", "join", "pause", "resume", "hand", "advance", "drain", "fund", "sweep"],
  ...["link", "linkOther", "fundLink", "resolveYes", "resolveNo", "resolveStale", "tally", "confirm", "void"],
  ...["finalize", "contest", "reread", "decide", "settle", "collect", "share", "prize", "close"],
  ...["sealed", "handSealed", "sealedSettle"],
  // Sprint 24: the creator's cancel.
  "cancel",
  // Sprint 25: the house's and a credit's openings, a team key's refused paid one, the credits' grants and closes.
  ...["openHouse", "openCredit", "openTeamPaid", "creditsSet", "creditsClose"],
  // Sprint 27: a voucher loaded and spent in one, its steps apart, and a seeder's entry.
  ...["voucherJoin", "voucherLoad", "voucherSpend", "voucherReclaim", "seederJoin"],
  // Sprint 26: an added prize and its settlement; the voucher authority rotated out and back.
  ...["sponsorAdd", "sponsorSettle", "voucherRole"],
];
/**
 * What the default seed's run must reach at least once (Sprint 15): a sealed entry and each of its refusals, a held fee
 * settled to each destination, its refusals, the close that waits for it, and SOL sent by hand to a SealedFee before
 * and after its creation. A held fee settled while paused is in `pausedOk` (I10′).
 */
export const MUST_REACH = [
  ...[/^sealed ok$/, /^sealed JoinWhilePaused$/, /^sealed CreationParamsChanged$/, /^sealed SealedEntryBelowFloor$/],
  ...[/^sealed SolUsdStale$/, /^sealed SolUsdConfidenceTooWide$/, /^sealed SealedEntryAboveMaxLamports$/],
  ...[/^sealed EntryTotalMismatch$/, /^sealedSettle-refunded ok$/, /^sealedSettle-kept ok$/],
  ...[/^sealedSettle NotFinalized$/, /^sealedSettle WrongSponsor$/, /^sealedSettle AlreadySettled$/],
  ...[/^close SealedFeesOpen$/, /^handSealed-funded ok$/, /^handSealed-live ok$/],
  // Sprint 24: a question asked twice while its marker lives (I19), and the cancel, its two refusals and its exit (I7′).
  ...[/^open(Paid|House|Credit) DuplicateQuestion$/, /^cancel ok$/, /^cancel NotCreator$/, /^cancel CancelAfterEntry$/],
  // Sprint 25: a team key opens only house campaigns, and judges none it opened; the house opens and cancels (I7′,
  // I10′); a house share leaves with the fee (I12′); a KOL's credit is spent, refused without one or once expired, and
  // burned on a cancel (I18); the record's grants and closes with each refusal (I14′).
  ...[/^openTeamPaid TeamKeyOpensHouse$/, /^(confirm|void|contest) TeamActOnOwnCampaign$/],
  ...[/^openHouse ok$/, /^openHouse NotHouseOpener$/, /^openHouse OpenWhilePaused$/, /^collect-house ok$/],
  ...[/^cancel-house ok$/, /^cancel NotHouseOpener$/, /^cancel-credit ok$/],
  ...[/^openCredit ok$/, /^openCredit NoCredit$/, /^openCredit CreditsExpired$/, /^openCredit OpenWhilePaused$/],
  ...[/^creditsSet-new ok$/, /^creditsSet ok$/, /^creditsSet NotCreditsAuthority$/, /^creditsSet CreditsAboveCeiling$/],
  ...[/^creditsSet CreditsRevisionMismatch$/, /^creditsClose ok$/, /^creditsClose-expired ok$/],
  ...[/^creditsClose CreditsNotClosable$/, /^creditsClose RentPayerNotStored$/, /^creditsClose NotCreditsAuthority$/],
  // Sprint 27: a voucher spent once or reclaimed once (I20), each step refused where it must be; a refund's voucher
  // principal to the fee vault (I20); a join valued at the last price or at none (I21); a seeder's every refusal.
  ...[/^voucherJoin(-fallback|-missing)? ok$/, /^voucherJoin JoinWhilePaused$/, /^voucherLoad ok$/],
  ...[/^voucherLoad NotVoucherAuthority$/, /^voucherLoad VoucherBelowMinEntry$/, /^voucherSpend(-[a-z]+)? ok$/],
  ...[/^voucherSpend VoucherExpired$/, /^voucherSpend WrongOwner$/, /^voucherReclaim ok$/],
  ...[/^voucherReclaim VoucherNotExpired$/, /^voucherReclaim WrongOwner$/],
  ...[/^settle-voucher-Refund ok$/, /^settle-voucher-OneSided ok$/],
  ...[/^(join|voucherJoin|voucherSpend)-fallback ok$/, /^(join|voucherJoin|voucherSpend)-missing ok$/],
  ...[/^seederJoin ok$/, /^seederJoin JoinWhilePaused$/, /^seederJoin CreationParamsChanged$/],
  ...[/^seederJoin SeederAmountOutOfRange$/, /^seederJoin SeederWindowClosed$/, /^seederJoin SolUsdStale$/],
  /^seederJoin SeederAboveMaxLamports$/,
  // Sprint 26: a prize added by a third party and by the creator, each refusal of the add in its order; its pot part
  // into the winners' D, back alone, or back with Brot's part on a void (I3′, I17); each refusal of the settlement;
  // the close waiting for it; a voucher reclaimed to the fee vault once its loader holds no role.
  ...[/^sponsorAdd ok$/, /^sponsorAdd-creator ok$/, /^sponsorAdd JudgeAddsNoPrize$/, /^sponsorAdd JoinWhilePaused$/],
  ...[/^sponsorAdd(-creator)? SponsorAmountOutOfRange$/, /^sponsorAdd SponsorAlreadyAdded$/],
  ...[/^sponsorAdd(-creator)? (CampaignNotOpen|EntriesClosed)$/, /^sponsorAdd(-creator)? SponsorAboveMaxLamports$/],
  ...[/^sponsorSettle-none ok$/, /^sponsorSettle-pot ok$/, /^sponsorSettle-whole ok$/, /^sponsorSettle-house ok$/],
  ...[/^sponsorSettle(-\w+)? NotFinalized$/, /^sponsorSettle(-\w+)? PrizeSponsorMismatch$/],
  ...[/^sponsorSettle(-\w+)? AlreadySettled$/, /^close SponsorPrizesOpen$/],
  ...[/^voucherRole-out ok$/, /^voucherRole-back ok$/, /^voucherReclaim-fee ok$/],
  // Sprint 28: a join and a voucher join with the Turbo, a bound one lamport short refused; the Turbo settled in every
  // mode, a Split with no Turbo winner and a late Turbo included (I16, I6′).
  ...[/^join-turbo ok$/, /^join TurboAboveMaxLamports$/, /^voucherJoin-turbo ok$/],
  ...[/^settle-turbo-Split ok$/, /^settle-turbo-Split-losers ok$/, /^settle-turbo-OneSided ok$/],
  ...[/^settle-turbo-Refund ok$/, /^settle-turbo-\w+-late ok$/],
];

/**
 * Every invariant after one operation. A closed campaign has no account left to change: it is checked on the
 * operation that closed it and again at the end of the run (`all`); every other campaign after every operation.
 */
async function checkAll(h: Harness, closedSeen: Set<number>, all = false) {
  const config = await readConfig(h.w);
  const feeVault = balance(h.w, h.feeVault);
  let checked = 0;
  for (let i = 0; i < h.camps.length; i++) {
    if (h.camps[i].closed && closedSeen.has(i) && !all) continue;
    if (h.camps[i].closed) closedSeen.add(i);
    checkCampaign(h.camps[i], await chainView(h, i, config, feeVault), h, `${h.camps[i].label}`);
    checked++;
  }
  checkWorld(h, config, feeVault);
  await checkLinks(h);
  return checked;
}

const histogram = (counts: Map<string, number>, separator = ", ") =>
  [...counts]
    .sort()
    .map(([k, n]) => `${k} ${n}`)
    .join(separator);

describe("money invariants", () => {
  test("randomized invariants", async () => {
    const h = await makeHarness();
    const r = seededRandom(SEED);
    const kinds = new Map<string, number>();
    const closedSeen = new Set<number>();
    let checks = 0;
    for (let i = 0; i < OPERATIONS; i++) {
      const op = drawOp(h, r);
      kinds.set(op.k, (kinds.get(op.k) ?? 0) + 1);
      try {
        await runOp(h, op);
        checks += await checkAll(h, closedSeen);
      } catch (error) {
        const tail = h.trace.slice(-8).join("\n  ");
        throw new Error(
          `seed ${SEED}, operation ${i + 1} of ${OPERATIONS} (${op.k}): ${(error as Error).message}\n  ${tail}`,
        );
      }
    }
    // Sprint 15: no held fee stays stuck. Each finalized campaign holding one goes through its exits, every check after
    // each step.
    await windDown(h, async () => {
      checks += await checkAll(h, closedSeen);
    }).catch((error: Error) => {
      throw new Error(`seed ${SEED}, winding down: ${error.message}\n  ${h.trace.slice(-8).join("\n  ")}`);
    });
    // The end of the run: every campaign once more, the closed ones too, and every link.
    checks += await checkAll(h, closedSeen, true).catch((error: Error) => {
      throw new Error(`seed ${SEED}, after the last operation: ${error.message}`);
    });
    const succeeded = new Map<string, number>();
    const refusals = new Map<string, number>();
    for (const line of h.trace) {
      const [k, ...rest] = line.split(" ");
      const outcome = rest.join(" ");
      if (outcome === "ok") succeeded.set(k, (succeeded.get(k) ?? 0) + 1);
      else refusals.set(`${k}: ${outcome}`, (refusals.get(`${k}: ${outcome}`) ?? 0) + 1);
    }
    console.log(`randomized invariants: seed ${SEED}, ${OPERATIONS} operations, ${checks} campaign checks`);
    console.log(`operations: ${histogram(kinds)}`);
    console.log(`succeeded: ${histogram(succeeded)}`);
    console.log(`succeeded while paused (I10′): ${histogram(h.pausedOk)}`);
    console.log(`exits, open count checked (I7): ${histogram(h.exits)}`);
    console.log(`refusals: ${histogram(refusals, " | ")}`);
    console.log(`campaigns ${h.camps.length}, closed ${h.camps.filter((c) => c.closed).length}, links ${h.links.size}`);
    const undrawn = KINDS.filter((k) => !kinds.has(k));
    console.log(`kinds not drawn: ${undrawn.length > 0 ? undrawn.join(", ") : "none"}`);
    expect(h.camps.length).toBeGreaterThan(0);
    if (SEED === DEFAULT_SEED && OPERATIONS === DEFAULT_OPERATIONS) {
      const missed = MUST_REACH.filter((want) => !h.trace.some((line) => want.test(line))).map(String);
      const pausedSettle = [...h.pausedOk.keys()].some((label) => label.startsWith("sealedSettle-"));
      // Sprint 25: a credit and a house campaign with entries each reach a snapshot exit (I7′), and a grant runs while
      // paused, no new money (I10′). Sprint 27: a voucher reclaimed while paused (I10′: no new money).
      const exits = [...h.exits.keys()];
      const freeExits = ["credit", "house"].filter((o) => exits.some((key) => key.includes(` ${o} entries`)));
      const pausedGrant = [...h.pausedOk.keys()].some((label) => label.startsWith("creditsSet"));
      const pausedReclaim = h.pausedOk.has("voucherReclaim");
      expect({ undrawn, missed, pausedSettle, freeExits, pausedGrant, pausedReclaim }).toEqual({
        ...{ undrawn: [], missed: [], pausedSettle: true, freeExits: ["credit", "house"], pausedGrant: true },
        pausedReclaim: true,
      });
    }
  }, 600_000);
});
