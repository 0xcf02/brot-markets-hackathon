/**
 * Purpose: the four joins of one wallet on one campaign, for the tests of the house demonstrations (Sprint 53): the user join,
 *          a voucher's, a seeder's and a sealed entry, each returned as sent so the caller can name the refusal of every path.
 * Version: 0.1.0
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { join } from "./flows";
import { version } from "./p1-support";
import * as P from "./program";
import { sealedEntry } from "./sealed-support";
import { expectOk, type Sent } from "./setup";
import type { UsdcWorld } from "./usdc-support";
import { load, seed, spend } from "./vouchers";

/** Each of the four joins by `who` on `campaign`: the user join, a voucher's, a seeder's, a sealed one. */
export async function fourJoins(w: UsdcWorld, who: KeyPairSigner, campaign: Address): Promise<Sent[]> {
  const sent: Sent[] = [];
  sent.push(await join(w, who, campaign, { side: P.Side.Yes, amount: P.SOL }));
  expectOk(await load(w, w.voucherAuthority, who.address, P.SOL));
  sent.push(await spend(w, who, campaign));
  sent.push(await seed(w, who, campaign, 10n, { expectedParamsVersion: await version(w) }));
  sent.push(await sealedEntry(w, who, campaign, { side: P.Side.No, entryUsd: 10n }));
  return sent;
}
