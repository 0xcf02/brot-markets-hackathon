/**
 * Purpose: Sprint 30's five instructions, the Fornada's, in pairs for the Codama spike and the SDK's builders test:
 *          each built by the Codama client (packages/sdk/src/idl/generated) or by the SDK's builder
 *          (packages/sdk/src/tx/builders/fornada.ts), then by the kit (./fornada-kit.ts), each argument away from zero
 *          where it can be, the legs after the listed slots.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 */
import {
  AccountRole,
  generateKeyPairSigner,
  type Address,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";

import * as T from "@brot/sdk/tx";

import * as C from "../../packages/sdk/src/idl/generated";
import { rawBuyIx, rawCloseIx, rawCreateIx, rawSettleIx, rawSettleTicketIx } from "./fornada-kit";
import * as P from "./program";

type Meta = { address: Address; role: AccountRole };
/** `ix` with `extra` after its listed accounts. */
const withAccounts = (ix: Instruction, extra: readonly Meta[]): Instruction => ({
  ...ix,
  accounts: [...(ix.accounts ?? []), ...extra],
});
const rw = (address: Address): Meta => ({ address, role: AccountRole.WRITABLE });
const ro = (address: Address): Meta => ({ address, role: AccountRole.READONLY });

const ID = 31n;
const SERIES = 5n;

/** The accounts both sides name. */
async function slots(who: TransactionSigner) {
  const [legA, legB, legC] = [await P.campaignPda(1n), await P.campaignPda(2n), await P.campaignPda(3n)];
  const fornada = await P.fornadaPda(ID);
  const next = await P.fornadaPda(ID + 1n);
  const baker = (await generateKeyPairSigner()).address;
  return {
    fornada,
    next,
    baker,
    legs: [legA, legB, legC],
    pairs: [legA, legB, legC].map((campaign) => ({ campaign, metricAccount: P.BTC_USD_ACCOUNT })),
    fornadaVault: await P.fornadaVaultPda(fornada),
    config: await P.configPda(),
    feeVault: await P.feeVaultPda(),
    ticket: await P.ticketPda(fornada, who.address, 4),
  };
}

const PICKS = Uint8Array.of(1, 0, 1, 0, 0);

/** The five pairs: Codama's instruction (the legs and the next Fornada appended by hand), then the kit's. */
export async function codamaPairs30(who: TransactionSigner): Promise<[Instruction, Instruction][]> {
  const s = await slots(who);
  const ticket = { index: 4, picks: PICKS, stake: 123_456n };
  return [
    [
      withAccounts(
        C.getFornadaCreateInstruction({
          ...{ opener: who, config: s.config, fornada: s.fornada, fornadaVault: s.fornadaVault },
          ...{ solUsdPrice: P.SOL_USD_ACCOUNT, id: ID, series: SERIES },
        }),
        s.pairs.flatMap((leg) => [rw(leg.campaign), ro(leg.metricAccount)]),
      ),
      await rawCreateIx(who, ID, SERIES, s.pairs),
    ],
    [
      withAccounts(
        C.getFornadaBuyTicketInstruction({
          ...{ baker: who, config: s.config, fornada: s.fornada, fornadaVault: s.fornadaVault, ticket: s.ticket },
          ...ticket,
        }),
        s.pairs.flatMap((leg) => [ro(leg.campaign), ro(leg.metricAccount)]),
      ),
      await rawBuyIx(who, s.fornada, ticket, s.pairs),
    ],
    [
      withAccounts(
        C.getFornadaSettleInstruction({
          ...{ fornada: s.fornada, fornadaVault: s.fornadaVault, feeVault: s.feeVault },
        }),
        s.legs.map(rw),
      ),
      await rawSettleIx(s.fornada, s.legs),
    ],
    [
      C.getFornadaSettleTicketInstruction({
        ...{ ticket: await P.ticketPda(s.fornada, s.baker, 2), fornada: s.fornada },
        ...{ fornadaVault: s.fornadaVault, baker: s.baker },
      }),
      await rawSettleTicketIx(s.fornada, s.baker, 2),
    ],
    [
      withAccounts(
        C.getFornadaCloseInstruction({
          ...{ fornada: s.fornada, fornadaVault: s.fornadaVault, rentPayer: s.baker, feeVault: s.feeVault },
        }),
        [rw(s.next), rw(await P.fornadaVaultPda(s.next))],
      ),
      await rawCloseIx(s.fornada, s.baker, s.next),
    ],
  ];
}

/** The same five, the SDK's builders against the kit's. */
export async function sdkPairs30(who: TransactionSigner): Promise<[Instruction, Instruction][]> {
  const s = await slots(who);
  const ticket = { index: 4, picks: PICKS, stake: 123_456n };
  return [
    [
      await T.buildFornadaCreate({ opener: who, id: ID, series: SERIES, legs: s.pairs }),
      await rawCreateIx(who, ID, SERIES, s.pairs),
    ],
    [
      await T.buildFornadaBuyTicket({
        baker: who,
        fornada: s.fornada,
        ...ticket,
        picks: [1, 0, 1] as never,
        legs: s.pairs,
      }),
      await rawBuyIx(who, s.fornada, ticket, s.pairs),
    ],
    [await T.buildFornadaSettle({ fornada: s.fornada, legs: s.legs }), await rawSettleIx(s.fornada, s.legs)],
    [
      await T.buildFornadaSettleTicket({ fornada: s.fornada, baker: s.baker, index: 2 }),
      await rawSettleTicketIx(s.fornada, s.baker, 2),
    ],
    [
      await T.buildFornadaClose({ fornada: s.fornada, rentPayer: s.baker, next: s.next }),
      await rawCloseIx(s.fornada, s.baker, s.next),
    ],
  ];
}
