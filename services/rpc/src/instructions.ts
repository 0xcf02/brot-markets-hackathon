/**
 * Purpose: what brot-rpc knows of the program's instructions and of a compiled message (Sprint 37 lane s37c and its
 *          fix round), in one place so the country gate and the nonce's shapes read the same sets: every opening
 *          (`user_open_campaign` 8, `user_open_with_credit` 35, `house_open_campaign` 36), the two that may name a
 *          co-creator (8 and 35), and every way money enters a campaign or a Fornada (`user_join_campaign` 9,
 *          `sponsor_join_campaign` 25, `sponsor_add_prize` 38, `seeder_join_campaign` 40, `user_join_with_voucher` 42,
 *          `fornada_buy_ticket` 46). The country gate refuses every opening and every join but the seeder's (decision
 *          D1 of 2026-11-01, Ronaldo: the seeder's entries are left out), failing closed. 35 and 36 are written here
 *          because the SDK's `INSTRUCTION_DISCRIMINATOR` lists neither; services/rpc/tests/gates-v5.test.ts holds
 *          every number to the IDL. And the message's account roles, read from its header.
 * Version: 0.1.1 (Sprint 36 lane s36f1: the seeder's join left out of the gate, D1)
 * Sprint:  37 (V1 switch-on), lane s37c; 36 (lane s36f1)
 */
import { INSTRUCTION_DISCRIMINATOR as D } from "@brot/sdk/read";

/** The IDL's discriminants the SDK's table does not list. */
export const USER_OPEN_WITH_CREDIT = 35;
export const HOUSE_OPEN_CAMPAIGN = 36;

/** The openings that may name a co-creator (spec §5.14); a house opening names none. */
export const CO_CREATED_OPENINGS: ReadonlySet<number> = new Set([D.userOpenCampaign, USER_OPEN_WITH_CREDIT]);
/** Every opening of a campaign. */
export const OPENINGS: ReadonlySet<number> = new Set([...CO_CREATED_OPENINGS, HOUSE_OPEN_CAMPAIGN]);
/** Every instruction that puts a wallet's money into a campaign or a Fornada. */
export const JOINS: ReadonlySet<number> = new Set([
  D.userJoinCampaign,
  D.sponsorJoinCampaign,
  D.sponsorAddPrize,
  D.seederJoinCampaign,
  D.userJoinWithVoucher,
  D.fornadaBuyTicket,
]);
/** The joins the country gate leaves out: the seeder's (D1 of 2026-11-01, Ronaldo: "deixe de fora as entradas de seeder"). */
export const UNGATED_JOINS: ReadonlySet<number> = new Set([D.seederJoinCampaign]);
/** What the country gate refuses from a listed country (K-11): every opening and every join but the seeder's. */
export const GATED: ReadonlySet<number> = new Set([...OPENINGS, ...JOINS].filter((n) => !UNGATED_JOINS.has(n)));

export type Compiled = { programAddressIndex: number; accountIndices?: readonly number[]; data?: Uint8Array };
export type Message = {
  accounts: readonly string[];
  header: { numSignerAccounts: number; numReadonlySignerAccounts: number; numReadonlyNonSignerAccounts: number };
  instructions: readonly Compiled[];
};

export const isSigner = (m: Message, i: number) => i < m.header.numSignerAccounts;
export function isWritable(m: Message, i: number): boolean {
  const signers = m.header.numSignerAccounts;
  if (i < signers) return i < signers - m.header.numReadonlySignerAccounts;
  return i < m.accounts.length - m.header.numReadonlyNonSignerAccounts;
}
export const exactly = (data: Uint8Array | undefined, bytes: readonly number[]) =>
  data !== undefined && data.length === bytes.length && bytes.every((b, i) => data[i] === b);
/** An instruction's program; undefined when it is named through a lookup table. */
export const programOf = (m: Message, ix: Compiled) => m.accounts[ix.programAddressIndex];
/** An instruction's accounts by address; undefined for one taken from a lookup table. */
export const accountsOf = (m: Message, ix: Compiled) => (ix.accountIndices ?? []).map((i) => m.accounts[i]);
