/**
 * Purpose: what the opening's LiteSVM tests share: a world with the founder's config, one team key
 *          and a funded creator; the default opening's arguments, and the canonical ones of the
 *          other four kinds; an opening sent with a slot or a byte changed; the captured
 *          confidences and the two rents the money checks compare.
 * Version: 0.1.0 (Sprint 24: the Loaf tier by default, a free opening's `Tier.None`, the marker's rent, 85/15)
 * Sprint:  02 (pot core on Pinocchio), lane D; 03 (the other kinds' arguments), lane F; 24
 */
import { type Address, type Instruction, type KeyPairSigner } from "@solana/kit";

import { BTC_PRICE, initConfig, newId, setTeam } from "./flows";
import * as I from "./instructions";
import * as P from "./program";
import { createWorld, fundedWallet, now, rentFor, send, START_TIME, type World } from "./setup";

/** Confidence of the captured BTC/USD and SOL/USD devnet accounts (exponent −8). */
export const BTC_CONF = 774_205_661n;
export const SOL_CONF = 655_484n;
/** The publish time `setPriceAccount` writes by default: fresh, 5 s before the world's clock. */
export const FRESH = START_TIME - 5n;
/** One second past the devnet `campaign_max_age` and `max_price_age` (120 s). */
export const STALE = START_TIME - 121n;
/** Account sizes (programs/brot-markets/tests/layout.rs): the campaign, its data-less vault and its question marker. */
export const CAMPAIGN_LEN = 1_024;
export const VAULT_LEN = 0;
export const QUESTION_LEN = 80;

export type OpeningWorld = World & { admin: KeyPairSigner; team: KeyPairSigner; creator: KeyPairSigner };

/** A world with the founder's config, one team key and a creator holding 100 SOL. */
export async function openingWorld(): Promise<OpeningWorld> {
  const w = await createWorld();
  const { admin } = await initConfig(w);
  // Two team keys: a team key opens a house campaign only while another is left to judge it (2026-10-26).
  const [team] = await setTeam(w, admin, 2);
  return { ...w, admin, team, creator: await fundedWallet(w) };
}

/** The default opening of tests/brot/flows.ts (BTC/USD above 110% in seven days, the Loaf tier), with `over`. */
export function openArgs(w: World, over: Partial<I.OpenArgs> = {}): I.OpenArgs {
  const id = newId();
  return {
    id,
    feedId: P.BTC_USD_FEED_ID,
    direction: P.Direction.Above,
    // One question per campaign (V5-PROGRAM-SPEC section 5.9): the default target moves by the id, in the feed's
    // raw units (10^-8 US$), so two default openings in one world never share a question key.
    target: (BTC_PRICE * 11n) / 10n + id,
    deadlineAt: now(w.client) + 7n * P.DAY,
    tier: P.Tier.Loaf,
    maxLamports: 10n * P.SOL,
    ...over,
  };
}

/** A team key's free opening (`Tier.None`): nothing paid; the SOL/USD price is still read for the minimum entry. */
export const FREE = { tier: P.Tier.None, maxLamports: 0n } as const;

/**
 * The canonical arguments of `kind` on `target` for a kind other than the price kind (D-j): no
 * feed, `Above`, and epoch 0 unless `over` names the epoch of an epoch kind.
 */
export const otherKind = (kind: number, target: bigint, over: Partial<I.OpenArgs> = {}): Partial<I.OpenArgs> => ({
  kind,
  target,
  feedId: new Uint8Array(32),
  direction: P.Direction.Above,
  epoch: 0n,
  ...over,
});

/** Changes a built opening before it is sent: a slot (`withSlot`) or the bytes (`withData`). */
export type Tamper = (ix: Instruction, args: I.OpenArgs) => Instruction | Promise<Instruction>;

/** Sends one opening by `creator`, with other slots for the price accounts and `tamper` applied last. */
export async function tryOpen(
  w: World,
  creator: KeyPairSigner,
  over: Partial<I.OpenArgs> = {},
  options: { slots?: { metric?: Address; solUsd?: Address; question?: Address }; tamper?: Tamper } = {},
) {
  const args = openArgs(w, over);
  const built = await I.openCampaignIx(creator, args, options.slots);
  const ix = options.tamper ? await options.tamper(built, args) : built;
  const campaign = await P.campaignPda(args.id);
  return { sent: await send(w, [ix]), args, campaign, vault: await P.vaultPda(campaign) };
}

/** The rent-exempt minimum of a campaign, of its vault and of its question marker, as this cluster charges it. */
export const rents = (w: World) => ({
  campaign: rentFor(w, CAMPAIGN_LEN),
  vault: rentFor(w, VAULT_LEN),
  question: rentFor(w, QUESTION_LEN),
});

/** A paid opening's split (TP section 3.4.16), the Loaf's 85/15 by default: the prize rounds down, the fee is the rest. */
export function split(paid: bigint, prizeBps = 8_500n) {
  const prize = (paid * prizeBps) / 10_000n;
  return { paid, prize, fee: paid - prize };
}
