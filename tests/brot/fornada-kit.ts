/**
 * Purpose: what the Fornada's tests share (V5-PROGRAM-SPEC 1.0.9 section 5.15, Sprint 30): a world with the house
 *          opener named and the FORNADA switch on; house campaigns as legs; a Fornada created, tickets bought, legs made
 *          final, the settlement, a ticket's payout and the close, through the SDK's builders; the Fornada and a ticket
 *          read back through the kit's own layouts; and the kit's raw builders, the independent shape the SDK's are
 *          compared with (tests/sdk/builders.test.ts).
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 *
 * `finalLeg` writes a leg's final state straight into LiteSVM (`Settled`, its outcome): a leg's own way there (its
 * resolution, review window, contest and snapshot) is every other test's; ./fornada-cycle.test.ts walks it once.
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import type { Side } from "@brot/sdk/read";
import {
  buildFornadaBuyTicket,
  buildFornadaClose,
  buildFornadaCreate,
  buildFornadaSettle,
  buildFornadaSettleTicket,
  buildSetSwitches,
} from "@brot/sdk/tx";

import { DEFAULT_SWITCHES, readCampaign } from "./flows";
import { houseOpened, rolesWorld, type RolesWorld } from "./free-openings";
import { decode, encode } from "./layouts";
import * as P from "./program";
import { accountData, expectOk, fundedWallet, send, type World } from "./setup";
import { CAMPAIGN } from "./structs";
import { FORNADA, TICKET } from "./structs-v5";

export const FORNADA_BIT = 1_024;
export const SOL = P.SOL;

export type FornadaWorld = RolesWorld & { bakers: KeyPairSigner[] };

let nextFornadaId = 9_000n;
/** A fresh Fornada id; the keeper draws its own. */
export const newFornadaId = () => nextFornadaId++;

/** The FORNADA switch on (or off), the other features as the kit's defaults. */
export const fornadaSwitchIx = (admin: KeyPairSigner, on = true) =>
  buildSetSwitches({
    admin,
    switches: {
      kindsEnabled: DEFAULT_SWITCHES.kinds_enabled,
      featuresEnabled: on
        ? DEFAULT_SWITCHES.features_enabled | FORNADA_BIT
        : DEFAULT_SWITCHES.features_enabled & ~FORNADA_BIT,
    },
  });

/** The roles world with the FORNADA switch on and four bakers holding 1,000 SOL each. */
export async function fornadaWorld(): Promise<FornadaWorld> {
  const w = await rolesWorld();
  expectOk(await send(w, [await fornadaSwitchIx(w.admin)]));
  const bakers = [];
  for (let i = 0; i < 4; i++) bakers.push(await fundedWallet(w, 1_000n));
  return { ...w, bakers };
}

/** `count` house campaigns opened by the house opener, each a possible leg. */
export async function openLegs(w: FornadaWorld, count = 3): Promise<Address[]> {
  const legs: Address[] = [];
  for (let i = 0; i < count; i++) legs.push((await houseOpened(w, w.opener)).campaign);
  return legs;
}

/** The legs as a ticket names them: each campaign and its stored metric account. */
export const legPairs = (w: World, legs: readonly Address[]) =>
  legs.map((campaign) => ({ campaign, metricAccount: readCampaign(w, campaign).metric_account as Address }));

/** Sends `fornada_create` by `opener` over `legs`. */
export async function tryCreate(
  w: World,
  opener: KeyPairSigner,
  legs: readonly Address[],
  over: { id?: bigint; series?: bigint } = {},
) {
  const id = over.id ?? newFornadaId();
  const ix = await buildFornadaCreate({ opener, id, series: over.series ?? 1n, legs: legPairs(w, legs) });
  const fornada = await P.fornadaPda(id);
  return { sent: await send(w, [ix]), id, fornada, vault: await P.fornadaVaultPda(fornada) };
}

/** `tryCreate` that must succeed. */
export async function created(w: FornadaWorld, legs: readonly Address[], over: { id?: bigint; series?: bigint } = {}) {
  const made = await tryCreate(w, w.opener, legs, over);
  return { ...made, sent: expectOk(made.sent) };
}

/** One ticket: its index, one pick per leg and its stake. */
export type Pick = { index?: number; picks: readonly number[]; stake: bigint };

/** Sends `fornada_buy_ticket` by `baker` over the Fornada's `legs`. */
export async function tryBuy(w: World, baker: KeyPairSigner, fornada: Address, legs: readonly Address[], t: Pick) {
  const index = t.index ?? 0;
  const built = await buildFornadaBuyTicket({
    baker,
    fornada,
    index,
    picks: t.picks as readonly Side[],
    stake: t.stake,
    legs: legPairs(w, legs),
  });
  return { sent: await send(w, [built]), ticket: await P.ticketPda(fornada, baker.address, index) };
}

/** `tryBuy` that must succeed. */
export async function bought(w: World, baker: KeyPairSigner, fornada: Address, legs: readonly Address[], t: Pick) {
  const made = await tryBuy(w, baker, fornada, legs, t);
  return { ...made, sent: expectOk(made.sent) };
}

/** Writes `leg`'s final state into LiteSVM: `Settled` with `outcome` (a void with `TeamOutsideCause`). */
export function finalLeg(w: World, leg: Address, outcome: number, status: number = P.Status.Settled) {
  const account = w.client.svm.getAccount(leg);
  if (!account.exists) throw new Error(`no leg at ${leg}`);
  const values = decode(CAMPAIGN, accountData(w, leg));
  const voidReason = outcome === P.Outcome.Void ? P.VoidReason.TeamOutsideCause : P.VoidReason.None;
  const data = encode(CAMPAIGN, { ...values, status, outcome, void_reason: voidReason });
  w.client.svm.setAccount({ ...account, address: leg, data });
}

/** `fornada_settle` over `legs` (the ones to record). */
export const settleIx = (fornada: Address, legs: readonly Address[]) => buildFornadaSettle({ fornada, legs });
/** `fornada_settle_ticket` of `baker`'s ticket `index`. */
export const settleTicketIx = (fornada: Address, baker: Address, index = 0) =>
  buildFornadaSettleTicket({ fornada, baker, index });
/** `fornada_close`, its rent to `rentPayer`, its rollover into `next` (routed by `admin` when it signs). */
export const closeIx = (fornada: Address, rentPayer: Address, next?: Address, admin?: KeyPairSigner) =>
  buildFornadaClose({ fornada, rentPayer, next, admin });

export const readFornada = (w: World, at: Address) => decode(FORNADA, accountData(w, at));
export const readTicket = (w: World, at: Address) => decode(TICKET, accountData(w, at));
/** True when nothing lives at `at` any more (closed). */
export const gone = (w: World, at: Address) => {
  const account = w.client.svm.getAccount(at);
  return !account.exists || account.lamports === 0n;
};

export * from "./fornada-raw";
