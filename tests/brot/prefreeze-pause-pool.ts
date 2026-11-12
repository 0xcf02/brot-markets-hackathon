/**
 * Purpose: the pool-price kind's two instructions in the pause test (Sprint 43): before the pause, the kind switched on
 *          with its parameters, the captured Raydium pool written at the clock and a campaign opened on it; under the
 *          pause, the window's first track (it takes no money into a campaign, only the window's rent) and the close
 *          of a window whose campaign no longer exists. Neither reads the pause.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind)
 */
import type { Address, KeyPairSigner, Instruction, TransactionSigner } from "@solana/kit";

import { DEFAULT_SWITCHES } from "./config-defaults";
import { newId } from "./flows";
import * as I from "./instructions";
import {
  KIND,
  PARAMS,
  POOL,
  POOL_ACCOUNTS,
  RECORD,
  spotOfCaptured,
  writeCapturedRecord,
  writePool,
  writeWindow,
} from "./pool-kit";
import { closePoolWindowIx, trackPoolWindowIx } from "./pool-window-kit";
import * as P from "./program";
import { setFixture } from "./readers";
import { expectOk, now, send, type Sent, type World } from "./setup";

/** The kind on, the pool at the clock, and a campaign opened on it by `creator`. */
export async function poolBeforePause(w: World, admin: TransactionSigner, creator: KeyPairSigner): Promise<Address> {
  const at = now(w.client);
  const world = w as Parameters<typeof writePool>[0];
  writePool(world, at);
  writeCapturedRecord(world, at);
  setFixture(w.client, "pool-cpmm-sol-active-base");
  for (const name of ["pool-cpmm-sol-active-vault0", "pool-cpmm-sol-active-vault1"]) setFixture(w.client, name);
  const switches = { ...DEFAULT_SWITCHES, kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | (1 << KIND) };
  expectOk(await send(w, [await I.setSwitchesIx(admin, switches)]));
  expectOk(await send(w, [await I.setKindParamsIx(admin, { slots: PARAMS })]));
  const id = newId();
  const args = {
    id,
    kind: KIND,
    direction: P.Direction.Above,
    feedId: new Uint8Array(32),
    target: spotOfCaptured() * 2n,
    deadlineAt: at + P.DAY,
    tier: P.Tier.Loaf,
    maxLamports: 10n * P.SOL,
  };
  expectOk(await send(w, [await I.openCampaignIx(creator, args, { metric: POOL, poolAccounts: POOL_ACCOUNTS })]));
  return P.campaignPda(id);
}

/** Under the pause: the first track of `campaign`'s window, and the close of a window of a campaign gone. */
export async function poolUnderPause(
  w: World,
  run: (name: string, ...ixs: Instruction[]) => Promise<Sent>,
  campaign: Address,
  payer: KeyPairSigner,
) {
  await run("TrackPoolWindow", await trackPoolWindowIx(payer, campaign, POOL, RECORD));
  const gone = await P.campaignPda(4_343n);
  await writeWindow(w, gone, payer.address);
  await run("ClosePoolWindow", await closePoolWindowIx(gone, payer.address));
}
