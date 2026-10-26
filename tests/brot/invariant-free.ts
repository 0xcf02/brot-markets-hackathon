/**
 * Purpose: the randomized test's free openings (V5-PROGRAM-SPEC sections 5.2 and 5.3; Sprint 25): a house opening by
 *          the house opener or a team key (a stranger refused, `NotHouseOpener`), outside the valve, its share at
 *          `house_share_bps`; a KOL's credit opening of a tier, counted by the valve, its credit consumed once (I18);
 *          and a team key's paid opening, which `user_open_campaign` refuses since Sprint 25 (`TeamKeyOpensHouse`). Each
 *          moves only the three rents, from its opener (I14′), and each meets the pause (I10′).
 * Version: 0.1.0
 * Sprint:  25 (house campaigns and Levain credits)
 */
import type { Address } from "@solana/kit";

import type { BrotErrorName } from "./errors";
import { BAKERY, BATCH, LOAF } from "./config-defaults";
import { HOUSE_SHARE_BPS } from "./invariant-credits";
import { clock, refreshBase, refreshSol, type Harness, type Plan } from "./invariant-harness";
import { DAY, entriesCloseFor, newCampaign, type CampaignSetup } from "./invariant-model";
import { countOpen, record, TARGET } from "./invariant-open";
import { questionOf } from "./invariant-question";
import * as I from "./instructions";
import * as I25 from "./instructions-25";
import * as P from "./program";

export type FreeOp =
  /** `who`: 0 the house opener, 1 and 2 a team key, 3 a stranger. */
  | { k: "openHouse"; who: number }
  | { k: "openCredit"; kol: number; tier: 1 | 2 | 3 }
  | { k: "openTeamPaid"; member: number };

/** Each tier's share, which a credit opening copies (spec 1.0 section 3.2): Loaf, Batch, Bakery. */
const TIER_SHARE = [LOAF, BATCH, BAKERY].map((t) => BigInt(t.creator_share_bps));
const TIER_NAME = ["loaf", "batch", "bakery"] as const;

/** A free opening's question at `target`, seven days long, with its campaign, vault and marker. */
async function asked(h: Harness, target: bigint) {
  const id = h.nextId;
  const t = clock(h);
  const deadline = t + 7n * DAY;
  refreshBase(h.w);
  // A free opening reads SOL/USD too (section 5.11), which the harness keeps fresh.
  refreshSol(h.w);
  const campaign = await P.campaignPda(id);
  const vault = await P.vaultPda(campaign);
  const q = await questionOf(target, deadline);
  const args = { id, feedId: P.BTC_USD_FEED_ID, target, deadlineAt: deadline, maxLamports: 0n };
  const setup = { deadline, opensAt: t, entriesCloseAt: entriesCloseFor(t, deadline), prize: 0n, openingFee: 0n };
  return { id, t, campaign, vault, q, args, setup };
}

/** The opener pays the three rents, and nothing else moves (I14′). */
function rents(h: Harness, opener: string, a: Awaited<ReturnType<typeof asked>>) {
  return new Map<string, bigint>([
    [opener, -(h.rent.campaign + h.rent.vault + h.rent.question)],
    [a.campaign, h.rent.campaign],
    [a.vault, h.rent.vault],
    [a.q.marker, h.rent.question],
  ]);
}

const opened = (h: Harness, a: Awaited<ReturnType<typeof asked>>, c: Omit<CampaignSetup, keyof typeof a.setup>) =>
  record(h, newCampaign({ ...a.setup, ...c }), a.campaign, a.vault, a.q);

/** `house_open_campaign`, in the program's order: the opener's role, the pause, then the question. */
export async function planOpenHouse(h: Harness, who: number): Promise<Plan> {
  const opener = who === 0 ? h.opener : who <= h.team.length ? h.team[who - 1] : h.bakers[0];
  const a = await asked(h, TARGET + 1n);
  const error: BrotErrorName | undefined =
    who > h.team.length
      ? "NotHouseOpener"
      : h.paused
        ? "OpenWhilePaused"
        : h.questions.has(a.q.key)
          ? "DuplicateQuestion"
          : undefined;
  return {
    ixs: [await I25.houseOpenIx(opener, a.args)],
    error,
    deltas: rents(h, opener.address, a),
    events: ["CampaignOpened"],
    apply: () => {
      opened(h, a, { label: `h${a.id}`, origin: "House", shareBps: HOUSE_SHARE_BPS, creator: opener.address });
    },
  };
}

/**
 * `user_open_with_credit`, in the program's order: the pause, the record (`NoCredit`), its expiry (`CreditsExpired`),
 * a credit of the tier left (`NoCredit`), the valve, then the question. One credit consumed (I18).
 */
export async function planOpenCredit(h: Harness, kolIndex: number, tier: 1 | 2 | 3): Promise<Plan> {
  const kol = h.kols[kolIndex];
  const held = h.credits.get(kol.address);
  const a = await asked(h, TARGET + 2n);
  const name = TIER_NAME[tier - 1];
  const error: BrotErrorName | undefined = h.paused
    ? "OpenWhilePaused"
    : !held
      ? "NoCredit"
      : a.t > held.expiresAt
        ? "CreditsExpired"
        : held[name] === 0
          ? "NoCredit"
          : countOpen(h) >= h.max
            ? "TooManyOpenCampaigns"
            : h.questions.has(a.q.key)
              ? "DuplicateQuestion"
              : undefined;
  return {
    ixs: [await I25.openWithCreditIx(kol, { ...a.args, tier })],
    error,
    deltas: rents(h, kol.address, a),
    events: ["CampaignOpened"],
    apply: () => {
      if (held) held[name] -= 1;
      opened(h, a, { label: `k${a.id}`, origin: "Credit", shareBps: TIER_SHARE[tier - 1], creator: kol.address });
    },
  };
}

/** A team key's paid opening: refused before the pause and the valve, since a team key opens only house campaigns. */
export async function planOpenTeamPaid(h: Harness, member: number): Promise<Plan> {
  const signer = h.team[member];
  const a = await asked(h, TARGET + 3n);
  return {
    ixs: [await I.openCampaignIx(signer, { ...a.args, tier: P.Tier.Loaf, maxLamports: 10n * P.SOL })],
    error: "TeamKeyOpensHouse",
    deltas: new Map<string, bigint>([[signer.address as Address, 0n]]),
    apply: () => undefined,
  };
}
