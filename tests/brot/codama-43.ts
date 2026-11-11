/**
 * Purpose: Sprint 43's two instructions, the pool window's track and close, in pairs for the Codama spike and the SDK's
 *          builders test: each built by the Codama client (packages/sdk/src/idl/generated) or by the SDK's builder
 *          (packages/sdk/src/tx/builders/pool-window.ts), then by the kit (./pool-window-kit.ts). Placeholders stand
 *          for the pool and its record: only the bytes and the slots are compared.
 * Version: 0.0.1
 * Sprint:  43 (the pool-price kind)
 */
import { generateKeyPairSigner, type Instruction, type TransactionSigner } from "@solana/kit";

import * as T from "@brot/sdk/tx";

import * as C from "../../packages/sdk/src/idl/generated";
import { closePoolWindowIx, poolWindowPda, trackPoolWindowIx } from "./pool-window-kit";
import * as P from "./program";

const ID = 43n;

/** The accounts both sides name: a campaign, its window, a pool and a record, and another wallet as the payee. */
async function slots() {
  const campaign = await P.campaignPda(ID);
  const [pool, record, payee] = await Promise.all([0, 1, 2].map(async () => (await generateKeyPairSigner()).address));
  return { campaign, window: await poolWindowPda(campaign), pool, record, payee };
}

/** The two pairs: Codama's instruction, then the kit's. */
export async function codamaPairs43(who: TransactionSigner): Promise<[Instruction, Instruction][]> {
  const s = await slots();
  const config = await P.configPda();
  return [
    [
      C.getTrackPoolWindowInstruction({
        ...{ payer: who, campaign: s.campaign, window: s.window, pool: s.pool, record: s.record, config },
      }),
      await trackPoolWindowIx(who, s.campaign, s.pool, s.record),
    ],
    [
      C.getClosePoolWindowInstruction({ window: s.window, campaign: s.campaign, payer: s.payee }),
      await closePoolWindowIx(s.campaign, s.payee),
    ],
  ];
}

/** The same two, the SDK's builders against the kit's. */
export async function sdkPairs43(who: TransactionSigner): Promise<[Instruction, Instruction][]> {
  const s = await slots();
  return [
    [
      await T.buildTrackPoolWindow({ payer: who, campaign: s.campaign, pool: s.pool, record: s.record }),
      await trackPoolWindowIx(who, s.campaign, s.pool, s.record),
    ],
    [
      await T.buildClosePoolWindow({ campaign: s.campaign, payer: s.payee }),
      await closePoolWindowIx(s.campaign, s.payee),
    ],
  ];
}
