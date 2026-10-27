/**
 * Purpose: the randomized test's added prizes (V5-PROGRAM-SPEC 1.0.5 section 5.5, Sprint 26): a prize added by a third
 *          party, by the campaign's creator or by a key that judges, and one settled, by anyone, sometimes with a thief
 *          in the sponsor's slot; each with its expected refusal in the program's order (sponsor_add_prize.rs,
 *          settle_sponsor_prize.rs), its balance changes and its event. The model keeps every prize, so the books hold
 *          its two parts (I1′), a Split counts its pot part in R (I3′), and the I17 check below holds the campaign's
 *          sponsor fields to it (invariant-sponsor-checks.ts).
 * Version: 0.0.2 (the review round: a house campaign's cancel returns Brot's part)
 * Sprint:  26 (sponsorship by added prizes)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { openingPaidLamports, splitPrize } from "@brot/sdk/read";

import { solUsdReading } from "./entry-price";
import type { BrotErrorName } from "./errors";
import { readCampaign } from "./flows";
import { clock, expectFields, refreshSol, type Harness, type Plan, type Rng } from "./invariant-harness";
import type { ModelCampaign } from "./invariant-model";
import * as I from "./instructions";
import * as I26 from "./instructions-26";
import * as P from "./program";
import { balance, rentFor } from "./setup";

/** One prize: its sponsor, whether the campaign's creator added it, its two parts and what came back of each. */
type Back = { settled: boolean; backPot: bigint; backBrot: bigint };
export type ModelPrize = { sponsor: string; creator: boolean; pot: bigint; brot: bigint } & Back;
/** `who`: a funded wallet of the pool (creators, the bank, the house opener) by index; -1 the campaign's creator,
 * -2 the admin, -3 a team key. `short`: `max_lamports` one lamport below the charge. */
export type SponsorOp =
  | { k: "sponsorAdd"; c: number; who: number; usd: bigint; short: boolean }
  | { k: "sponsorSettle"; c: number; s: number; thief: boolean };
export const SPONSOR_KINDS = new Set(["sponsorAdd", "sponsorSettle"]);

const PRIZES = new WeakMap<ModelCampaign, ModelPrize[]>();
export function prizesOf(c: ModelCampaign): ModelPrize[] {
  const known = PRIZES.get(c) ?? [];
  PRIZES.set(c, known);
  return known;
}
export const livePrizes = (c: ModelCampaign) => prizesOf(c).filter((p) => !p.settled);
export const sponsorsOf = (c: ModelCampaign) => prizesOf(c).map((p) => p.sponsor);
export const thirdParties = (c: ModelCampaign) => prizesOf(c).filter((p) => !p.creator);
export const sum = (xs: bigint[]) => xs.reduce((n, x) => n + x, 0n);

/** What the vault still holds of the prizes: a pot part not returned outside a Split, and every Brot part kept. */
export function sponsorHeld(c: ModelCampaign): bigint {
  const split = c.snapshot?.mode === "Split";
  return sum(prizesOf(c).map((p) => (split || p.settled ? 0n : p.pot) + p.brot - p.backBrot));
}

/** The rule that pays a prize back (`prizes::rules::prize_return`): Brot's part on a void, on a cancel (6) of the house's. */
export function returnOf(c: ModelCampaign, p: ModelPrize) {
  const mode = c.snapshot?.mode;
  if (mode === "Split") return { pot: 0n, brot: 0n };
  const voided = c.outcome === "Void" && c.voidReason !== 0 && (c.voidReason !== 6 || c.origin === "House");
  return { pot: p.pot, brot: mode === "OneSided" || !voided ? 0n : p.brot };
}

/** The wallets that may add a prize and can pay one: the creators, the bank (the voucher authority), the opener. */
const poolOf = (h: Harness): KeyPairSigner[] => [...h.creators, h.bank, h.opener];
function signerOf(h: Harness, c: ModelCampaign, who: number): KeyPairSigner {
  if (who === -2) return h.admin;
  if (who === -3) return h.team[0];
  const creator = [...poolOf(h), ...h.kols, ...h.team].find((k) => k.address === c.creator);
  return who === -1 && creator ? creator : poolOf(h)[Math.max(0, who)];
}

/** Mostly an add on a campaign still taking entries; a settlement of a live prize otherwise (a settled one now and
 * then: `AlreadySettled`), with a thief in the sponsor's slot now and then. */
export function drawSponsorOp(h: Harness, r: Rng, open: readonly number[]): SponsorOp | null {
  if (open.length === 0) return null;
  const x = r.next();
  const holding = open.filter((i) => prizesOf(h.camps[i]).length > 0);
  if (x < 0.35 && holding.length > 0) {
    const c = r.pick(holding);
    const all = prizesOf(h.camps[c]);
    const live = livePrizes(h.camps[c]);
    const p = live.length > 0 && r.next() < 0.85 ? r.pick(live) : r.pick(all);
    return { k: "sponsorSettle", c, s: all.indexOf(p), thief: r.next() < 0.15 };
  }
  const t = clock(h);
  const taking = open.filter((i) => h.camps[i].phase === "Open" && t < h.camps[i].entriesCloseAt);
  const c = r.pick(taking.length > 0 && r.next() < 0.85 ? taking : open);
  const y = r.next();
  const funded = poolOf(h)
    .map((k, i) => [k, i] as const)
    .filter(([k]) => k.address !== h.camps[c].creator && balance(h.w, k.address) >= 100n * P.SOL);
  const drawn = y < 0.62 && funded.length > 0 ? r.pick(funded)[1] : y < 0.85 ? -1 : y < 0.93 ? -2 : -3;
  // A creator drained by the run cannot pay its own prize (a System Program refusal): a funded wallet adds instead.
  const broke = drawn === -1 && balance(h.w, h.camps[c].creator as Address) < 100n * P.SOL;
  const who = broke ? (funded[0]?.[1] ?? -2) : drawn;
  const usd = who === -1 ? r.pick([1n, 7n, 60n, 900n, 1_000_001n]) : r.pick([500n, 750n, 2_500n, 5_000n, 499n, 5_001n]);
  return { k: "sponsorAdd", c, who, usd, short: r.next() < 0.08 };
}

export function planSponsor(h: Harness, op: SponsorOp): Promise<Plan> {
  return op.k === "sponsorAdd" ? planAdd(h, op) : planSettle(h, op);
}

async function planAdd(h: Harness, op: Extract<SponsorOp, { k: "sponsorAdd" }>): Promise<Plan> {
  const c = h.camps[op.c];
  const { campaign, vault } = h.addrs[op.c];
  const signer = signerOf(h, c, op.who);
  refreshSol(h.w);
  const reading = solUsdReading(h.w);
  const cost = openingPaidLamports(op.usd, reading.price - reading.conf, reading.exponent);
  const stored = c.closed ? null : readCampaign(h.w, campaign);
  const parts = splitPrize(cost, (stored?.sponsor_prize_bps as number) ?? 10_000);
  const creator = signer.address === c.creator;
  const rent = rentFor(h.w, 128);
  // The program's order (sponsor_add_prize.rs): the judges, the campaign (closed: no account), Open, the entry close,
  // the pause, one prize per wallet, the range and the places, the creator's minimum, the bound.
  const judge = signer.address === h.admin.address || h.team.some((k) => k.address === signer.address);
  const range = creator ? op.usd <= 1_000_000n : op.usd >= 500n && op.usd <= 5_000n;
  const error: BrotErrorName | undefined = judge
    ? "JudgeAddsNoPrize"
    : c.closed
      ? "WrongOwner"
      : c.phase !== "Open"
        ? "CampaignNotOpen"
        : clock(h) >= c.entriesCloseAt
          ? "EntriesClosed"
          : h.paused
            ? "JoinWhilePaused"
            : livePrizes(c).some((p) => p.sponsor === signer.address)
              ? "SponsorAlreadyAdded"
              : !range
                ? "SponsorAmountOutOfRange"
                : !creator && thirdParties(c).length >= 3
                  ? "TooManySponsors"
                  : creator && cost < (stored?.min_entry_lamports as bigint)
                    ? "SponsorAmountOutOfRange"
                    : op.short
                      ? "SponsorAboveMaxLamports"
                      : undefined;
  const maxLamports = op.short ? cost - 1n : cost;
  const ix = await I26.sponsorAddPrizeIx(signer, campaign, { usd: op.usd, maxLamports });
  const address = await P.prizeSponsorPda(campaign, signer.address);
  return {
    ixs: [ix],
    error,
    label: creator ? "sponsorAdd-creator" : undefined,
    deltas: new Map<string, bigint>([
      [signer.address, -(cost + rent)],
      [vault, cost],
      [address, rent],
    ]),
    events: ["SponsorPrizeAdded"],
    verify: ([added]) =>
      expectFields(added, { paid: [cost], prize_lamports: [parts.pot], brot_lamports: [parts.brot] }),
    apply: () => {
      c.seq += 1n;
      c.sponsorPot += parts.pot;
      c.sponsorBrot += parts.brot;
      prizesOf(c).push({ sponsor: signer.address, creator, ...parts, settled: false, backPot: 0n, backBrot: 0n });
    },
  };
}

async function planSettle(h: Harness, op: Extract<SponsorOp, { k: "sponsorSettle" }>): Promise<Plan> {
  const c = h.camps[op.c];
  const p = prizesOf(c)[op.s];
  const { campaign, vault } = h.addrs[op.c];
  const rent = rentFor(h.w, 128);
  const finalized = c.snapshot !== null && (c.phase === "Settling" || c.phase === "Settled");
  // The program's order (settle_sponsor_prize.rs): a closed prize, the stored keys, finalized.
  const error: BrotErrorName | undefined = p.settled
    ? "AlreadySettled"
    : op.thief
      ? "PrizeSponsorMismatch"
      : !finalized
        ? "NotFinalized"
        : undefined;
  const honest = await I26.settleSponsorPrizeIx(campaign, p.sponsor as Address);
  const ix = op.thief ? I.withSlot(honest, 3, { address: h.sink }) : honest;
  const back = finalized ? returnOf(c, p) : { pot: 0n, brot: 0n };
  const returned = back.pot + back.brot;
  return {
    ixs: [ix],
    error,
    label: `sponsorSettle-${returned === 0n ? "none" : back.brot === 0n ? "pot" : c.voidReason === 6 ? "house" : "whole"}`,
    deltas: new Map<string, bigint>([
      [vault, -returned],
      [p.sponsor, returned + rent],
      [await P.prizeSponsorPda(campaign, p.sponsor as Address), -rent],
    ]),
    events: ["SponsorPrizeSettled"],
    verify: ([settled]) => expectFields(settled, { prize_returned: [returned], rent_returned: [rent] }),
    apply: () => {
      c.seq += 1n;
      p.settled = true;
      p.backPot = back.pot;
      p.backBrot = back.brot;
      c.paidOut += returned;
      c.ledger.push({ to: p.sponsor, amount: returned, kind: "sponsor" });
    },
  };
}
