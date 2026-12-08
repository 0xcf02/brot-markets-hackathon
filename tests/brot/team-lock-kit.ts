/**
 * Purpose: what the team-act lock's LiteSVM tests share (Sprint 58 [FD 2026-12-06]): the binaries a run can use (the devnet build
 *          always, the mainnet one when `target/mainnet/brot_markets.so` is built, and the pre-lock base's when `LOCK_BASE_SO` names
 *          it), and a world with campaigns of each currency in review as stale-feed voids, a wallet that joined every one and was then
 *          named to the team (`barred`), a team key with no entry (`clear`) and a second one (`spare`), campaigns where `barred` holds none (a wallet `other`'s), and
 *          campaigns where it holds a seeder's and a voucher's entry, the clock inside the window.
 * Version: 0.2.0 (Sprint 58 fix round: campaigns where `barred` holds none, and its seeder and voucher entries; 0.1.0)
 * Sprint:  58 (lane qp)
 *
 * `LOCK_BASE_SO` is the run that fails without the lock: a binary built from the commit before it (its three acts take five accounts,
 * not six), loaded in place of the devnet build; every team act built here then drops its `signer_entry` slot, so it reaches the base
 * program as the base reads it, and the barred wallet's act succeeds there, which the tests assert it must not.
 */
import { existsSync, readFileSync } from "node:fs";
import type { Address, Instruction, KeyPairSigner } from "@solana/kit";

import { decodeEntry, entryAddress } from "@brot/sdk/read";
import { buildSetTeam, buildTallyLateJoins } from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import { tryOpen } from "./opening";
import * as P from "./program";
import { accountData, expectOk, fundedWallet, send } from "./setup";
import { withProgram } from "./setup-program";
import { fundUsdc, joinUsdc, openUsdc, USD, usdcWorld, type UsdcWorld } from "./usdc-support";
import { load, resolveVoid, seed, spend } from "./vouchers";

export const MAINNET_SO = "target/mainnet/brot_markets.so";
const BASE_SO = process.env.LOCK_BASE_SO;
export type Cluster = "devnet" | "mainnet" | "base";
/** The binaries a run can use; with `LOCK_BASE_SO` set the run is the base's alone. */
export const CLUSTERS: [Cluster, boolean][] = [
  ["devnet", BASE_SO === undefined],
  ["mainnet", BASE_SO === undefined && existsSync(MAINNET_SO)],
  ["base", BASE_SO !== undefined && existsSync(BASE_SO)],
];

/** `make` in a world running `cluster`'s binary. */
export async function inWorld<T>(cluster: Cluster, make: () => Promise<T>): Promise<T> {
  if (cluster === "devnet") return make();
  return withProgram(new Uint8Array(readFileSync(cluster === "mainnet" ? MAINNET_SO : BASE_SO!)), new Set(), make);
}

/** The act as `cluster`'s binary reads it: the base's acts have no `signer_entry` slot (3). */
export const asBuilt = (cluster: Cluster, ix: Instruction): Instruction =>
  cluster === "base" ? { ...ix, accounts: ix.accounts?.filter((_, i) => i !== 3) } : ix;

export type Currency = "SOL" | "USDC";
export const CURRENCIES: Currency[] = ["SOL", "USDC"];

export type LockWorld = UsdcWorld & {
  cluster: Cluster;
  /** Joined every campaign, then named to the team: the key the lock bars. */
  barred: KeyPairSigner;
  /** A team key with no entry in any campaign, and a second one. */
  clear: KeyPairSigner;
  spare: KeyPairSigner;
};

/** Reads `baker`'s entry in `campaign` and tallies every join it has not tallied. */
async function tally(w: UsdcWorld, campaign: Address, baker: Address) {
  const entry = decodeEntry({ owner: P.PROGRAM_ID, data: accountData(w, await entryAddress(campaign, baker)) });
  const ix = await buildTallyLateJoins({ campaign, baker, from: entry.joinsTallied, to: entry.joinCount });
  expectOk(await send(w, [ix]));
}

/**
 * A world in which `barred` holds an entry (1 SOL, or US$10, on YES) in each of `counts[currency]` campaigns of each currency, and
 * `other`, a wallet that is never named to the team, in each of `free[currency]` more (where `barred` holds none); every campaign
 * resolved as a stale-feed void (the team may confirm it, void it with its own reason or contest it) and its holder tallied; then
 * the admin names `[clear, barred, spare]` to the team: `barred` joined first and was named after, the order rule 3 leaves open.
 */
export async function lockWorld(
  cluster: Cluster,
  counts: Record<Currency, number>,
  free: Record<Currency, number> = { SOL: 0, USDC: 0 },
  /** Entries `barred` holds in SOL campaigns of its own, made as a seeder (US$500) and with a voucher, not as a plain baker. */
  kinds: ("seeder" | "voucher")[] = [],
) {
  const w = await usdcWorld();
  const [barred, spare, other] = [
    await fundedWallet(w, 100n),
    await fundedWallet(w, 100n),
    await fundedWallet(w, 100n),
  ];
  for (const holder of [barred, other]) await fundUsdc(w, holder.address, 10_000n * USD);
  const opened: Record<Currency, Address[]> = { SOL: [], USDC: [] };
  const unheld: Record<Currency, Address[]> = { SOL: [], USDC: [] };
  const holders = new Map<Address, Address>();
  for (const currency of CURRENCIES) {
    const plan = [...Array(counts[currency]).fill(barred), ...Array(free[currency]).fill(other)] as KeyPairSigner[];
    for (const holder of plan) {
      const open = currency === "SOL" ? await tryOpen(w, w.creator) : await openUsdc(w);
      expectOk(open.sent);
      (holder === barred ? opened : unheld)[currency].push(open.campaign);
      holders.set(open.campaign, holder.address);
      const side = P.Side.Yes;
      expectOk(
        currency === "SOL"
          ? await join(w, holder, open.campaign, { side, amount: P.SOL })
          : await joinUsdc(w, holder, open.campaign, side, 10n * USD),
      );
    }
  }
  const special: Record<string, Address> = {};
  for (const kind of kinds) {
    const open = await tryOpen(w, w.creator);
    expectOk(open.sent);
    special[kind] = open.campaign;
    holders.set(open.campaign, barred.address);
    if (kind === "voucher") expectOk(await load(w, w.voucherAuthority, barred.address, P.SOL));
    expectOk(kind === "seeder" ? await seed(w, barred, open.campaign, 500n) : await spend(w, barred, open.campaign));
  }
  for (const [campaign, holder] of holders) {
    await resolveVoid(w, campaign);
    await tally(w, campaign, holder);
    if (readCampaign(w, campaign).status !== P.Status.InReview) throw new Error("the campaign is not in review");
  }
  const team = [w.team.address, barred.address, spare.address];
  const naming = await buildSetTeam({ cluster: cluster === "mainnet" ? "mainnet" : "devnet", admin: w.admin, team });
  expectOk(await send(w, [naming]));
  const world: LockWorld = { ...w, cluster, barred, clear: w.team, spare };
  return { w: world, opened, unheld, special };
}
