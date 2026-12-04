/**
 * Purpose: the four R3 questions (107, 108, 112 and 121: Brot's count of the ledger, QUESTION-FORMATS-SPEC 8.3; compiled out of the mainnet
 *          build, off on devnet, house-only) on the surfnet, in SOL and USDC, by the R3 path: the admin names a poster and the four rule
 *          hashes (`admin_set_ledger`, read back from `LedgerRules`), the HOUSE opens the question (free, `cake_create` and the opening in
 *          one transaction, `LedgerRules` leading the tail), bakers join on `LedgerRules`' tail, anyone sends the deadline's Clock
 *          record (`buildLedgerClockRecord`: it fixes the counted range's end), the POSTER posts the totals over the Cake's own range
 *          (`ledger_post`), the Cake and the campaign resolve YES, the 24-hour review is crossed and everything is paid to the unit. `121v`
 *          is the same question where NOBODY POSTS: once the post's window has passed the Cake voids `MissedWindow` and every entry is
 *          paid back whole. The LiteSVM references are questions-ledger.test.ts and questions-ledger-money.test.ts.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part B)
 */
import { generateKeyPairSigner, getAddressEncoder, type Address } from "@solana/kit";

import {
  decodeLedgerRules,
  Format,
  ledgerPoster,
  ledgerRuleHash,
  LEDGER_RULE,
  Outcome,
  Status,
  SubjectSource,
  VoidReason,
  ledgerRulesAddress,
  type CakeQuestion,
} from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { account, airdrop, expectOk, send } from "../../validator/rpc";
import { newCx, readCampaign, record, tallyAndFinalize, twoBakers } from "./campaign-flow";
import { contestAndReread, type Plan } from "./campaign-contest";
import { payAll } from "./campaign-pay";
import { openCakeCampaign, readCake, resolveCake } from "./cake-flow";
import type { Scenario } from "./scenarios";
import { advance, check, houseKindsOn, nowOf, say, SOL, switchOn, type QWorld } from "./world";

const WEEK = 7n * 86_400n;
const HOUSE = 32;
export const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);
export const DATA_HASH = new Uint8Array(32).fill(0x11);

type Q = 107 | 108 | 112 | 121;

/** The question as the house names it: the rule, its subjects and its gap or line (the programs by-program rules count). */
export function questionOf(n: Q, programs: Address[], deadlineAt: bigint): CakeQuestion & { line?: bigint } {
  const ledger = (field: number, group = 0, pool?: Address) => ({ source: SubjectSource.Ledger, field, group, pool });
  const ruleHash = ledgerRuleHash(
    n === 107
      ? LEDGER_RULE.byProgram
      : n === 108
        ? LEDGER_RULE.lead
        : n === 112
          ? LEDGER_RULE.burnedFees
          : LEDGER_RULE.transactions,
  );
  switch (n) {
    case 107:
      return {
        ...{ format: Format.Duel, minGap: 10n, deadlineAt, ruleHash },
        subjects: [ledger(LEDGER_RULE.byProgram, 0, programs[0]), ledger(LEDGER_RULE.byProgram, 1, programs[1])],
      };
    case 108:
      return {
        format: Format.OverUnder,
        minGap: 1n,
        deadlineAt,
        ruleHash,
        subjects: [ledger(LEDGER_RULE.lead, 0, programs[0])],
      };
    case 112:
      return {
        format: Format.OverUnder,
        line: 1_000_000n,
        deadlineAt,
        ruleHash,
        subjects: [ledger(LEDGER_RULE.burnedFees)],
      };
    default:
      return {
        format: Format.OverUnder,
        line: 5_000n,
        deadlineAt,
        ruleHash,
        subjects: [ledger(LEDGER_RULE.transactions)],
      };
  }
}

/** The house's world: HOUSE on, kind 19 a house kind, the formats section, and the poster and the allowlist set by the admin. */
export async function start(w: QWorld, usdc: boolean) {
  await switchOn(w, "R3: house, kind 19 and the formats", {
    ...{ features: (usdc ? 256 : 0) | HOUSE, kinds: [19], formats: [Format.OverUnder, Format.Duel] },
  });
  await houseKindsOn(w, [19]);
  const poster = await generateKeyPairSigner();
  await airdrop(w.rpc, poster.address, 10n * SOL);
  const allowlist = [0, 1, 2, 3].map(ledgerRuleHash);
  expectOk(
    await send(w.rpc, w.admin, [await B.buildAdminSetLedger({ admin: w.admin, poster: poster.address, allowlist })]),
    "admin_set_ledger",
  );
  const rules = decodeLedgerRules((await account(w.rpc, await ledgerRulesAddress()))!);
  check(ledgerPoster(rules) === poster.address, "admin_set_ledger: LedgerRules names the poster, read back");
  const cx = await newCx(w, usdc);
  cx.r3 = true;
  return { cx, poster };
}

/** Two program addresses in the byte order a duel names them. */
export const programs = async () =>
  (await Promise.all([0, 1].map(async () => (await generateKeyPairSigner()).address))).sort((a, b) =>
    Buffer.compare(Buffer.from(getAddressEncoder().encode(a)), Buffer.from(getAddressEncoder().encode(b))),
  );

/** Open, bake and send the deadline's Clock record; returns what a post needs. */
async function toClockRecord(w: QWorld, usdc: boolean, n: Q) {
  const { cx, poster } = await start(w, usdc);
  const deadlineAt = onGrid((await nowOf(w)) + WEEK);
  const q = questionOf(n, await programs(), deadlineAt);
  const opening = await openCakeCampaign(cx, q, `question ${n}`, { house: true });
  expectOk(await opening.send(), `question ${n}: the house's opening`);
  const bakers = await twoBakers(cx, opening.campaign, opening.cake);
  record(cx, `question ${n}`, opening.campaign, [opening.creator.address, ...bakers.map((b) => b.address)]);
  await advance(w, deadlineAt + 10n - (await nowOf(w)));
  const clock = await B.buildLedgerClockRecord({ owner: opening.campaign, subjectCount: q.subjects.length });
  expectOk(await send(w.rpc, cx.keeper, [clock]), `question ${n}: the deadline's Clock record`);
  return { cx, poster, q, opening, deadlineAt };
}

export async function run(w: QWorld, usdc: boolean, n: Q, end?: Plan) {
  const { cx, poster, q, opening } = await toClockRecord(w, usdc, n);
  const cake = await readCake(cx, opening.cake);
  const [fromSlot, toSlot, clockTime] = [cake.createdSlot, cake.records[0]!.measureSlot, cake.records[0]!.eventAt];
  const crossed = n === 112 || n === 121;
  const totals: [bigint, bigint] = n === 107 ? [1_000n, 989n] : n === 108 ? [1n, 0n] : [q.line!, 0n];
  const args = {
    ...{ ruleHash: Uint8Array.from(cake.content.ruleHash), fromSlot, toSlot, totals, crossed, dataHash: DATA_HASH },
    ...{ crossingSlot: crossed ? toSlot : 0n, crossingTime: crossed ? clockTime : 0n },
  };
  expectOk(
    await send(w.rpc, poster, [await B.buildLedgerPost({ poster, owner: opening.campaign, args })]),
    `question ${n}: ledger_post`,
  );
  const resolved = await resolveCake(cx, opening.campaign, opening.cake);
  check(resolved.winners === 1, `question ${n}: the Cake's winner is YES`);
  const c = await readCampaign(cx, opening.campaign);
  check(c.status === Status.InReview && c.outcome === Outcome.Yes, `question ${n}: YES, in review`);
  check(c.reviewWindowSecs >= 86_400, `question ${n}: R3's review is at least 24 hours (${c.reviewWindowSecs} s)`);
  // The kind 19 arm's cut-off waits 60 s past the crossing's time before a late join is read.
  await advance(w, 61n);
  // R3's post cannot be re-read: a contest goes to the admin (stage 2), who confirms.
  if (end) await contestAndReread(cx, opening.campaign, opening.cake, [], end);
  else await tallyAndFinalize(cx);
  const paid = await payAll(cx, { outcome: "Yes" });
  return `posted ${totals.join(" and ")}${crossed ? " crossed" : ""}, YES; ${paid.parties} wallets paid as owed`;
}

/** Nobody posts: past the post's window the Cake voids `MissedWindow` and every entry is paid whole. */
async function nobodyPosts(w: QWorld, usdc: boolean) {
  const { cx, opening, deadlineAt } = await toClockRecord(w, usdc, 121);
  say("r3", "nobody posts");
  await advance(w, deadlineAt + 10n + 86_401n - (await nowOf(w)));
  const resolved = await resolveCake(cx, opening.campaign, opening.cake);
  check(resolved.state === 2 && resolved.voidReason === VoidReason.MissedWindow, "121v: the Cake voids MissedWindow");
  const c = await readCampaign(cx, opening.campaign);
  check(c.outcome === Outcome.Void && c.status === Status.InReview, "121v: the campaign is void, in review");
  await advance(w, 61n);
  await tallyAndFinalize(cx);
  const paid = await payAll(cx, { outcome: "Void", voidReason: VoidReason.MissedWindow });
  return `void MissedWindow, everyone paid back as owed (${paid.parties} wallets)`;
}

export const ledgerRuns: Record<string, Scenario> = {
  "107": (w, u) => run(w, u, 107),
  "108": (w, u) => run(w, u, 108),
  "112": (w, u) => run(w, u, 112),
  "121": (w, u) => run(w, u, 121),
  "121v": nobodyPosts,
};
