/**
 * Purpose: the opening transactions of QUESTION-FORMATS-SPEC 1.0.2 section 8.2, built to their wire size: a legacy
 *          transaction (the SDK refuses lookup tables) with one signature, a blockhash, `SetComputeUnitLimit` and
 *          `SetComputeUnitPrice`, and the opening as the stub table and today's Codama client shape it, with the
 *          accounts after the listed slots that section 5.1 adds. Every path: `house_pot_open`, `pot_open` paid and by
 *          credit, and kind 19's pair (`cake_create` and today's paid, credit or house opening in one transaction).
 * Version: 0.1.1 (Sprint 46: kinds 9 and 10 through today's three openings, `clockStakeOpenings`)
 * Sprint:  44 (the fix round: the measurement script became ./tx-size.test.ts and this kit); 46. Needs no binary.
 */
import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  generateKeyPairSigner,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Blockhash,
  type Instruction,
  type KeyPairSigner,
} from "@solana/kit";

import { Currency as Coin } from "@brot/sdk/read";
import { buildHouseOpenCampaign, buildOpenCampaign, buildOpenWithCredit } from "@brot/sdk/tx";

import { getHouseOpenCampaignInstructionDataEncoder } from "../../packages/sdk/src/idl/generated/instructions/houseOpenCampaign";
import { getUserOpenCampaignInstructionDataEncoder } from "../../packages/sdk/src/idl/generated/instructions/userOpenCampaign";
import { getUserOpenWithCreditInstructionDataEncoder } from "../../packages/sdk/src/idl/generated/instructions/userOpenWithCredit";
import { ix, ro, rw, signer } from "./instructions";
import * as P from "./program";
import { stub, stubAddresses, stubIx } from "./stubs-v5";

/** Solana's packet limit for one transaction (PACKET_DATA_SIZE). */
export const LIMIT = 1_232;
const COMPUTE_BUDGET = "ComputeBudget111111111111111111111111111111" as Address;
const BLOCKHASH = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi" as Blockhash;
const USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" as Address;
type Meta = ReturnType<typeof ro>;

export type Path = "house_pot_open" | "pot_open paid" | "pot_open credit" | `kind 19 + ${Today}`;
export type Today = "user_open_campaign" | "user_open_with_credit" | "house_open_campaign";
export type Currency = "SOL" | "USDC";
/** The accounts a question passes after the listed slots: `n` counter subjects, or a level format's four live prices. */
export type Subjects = { counters: number } | { level: 4 };
export type Case = { path: Path; currency: Currency; subjects: Subjects; operators: boolean };

const u32le = (v: number) => Uint8Array.from([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24]);
const budget = (): Instruction[] => [
  { programAddress: COMPUTE_BUDGET, accounts: [], data: Uint8Array.of(2, ...u32le(1_400_000)) },
  { programAddress: COMPUTE_BUDGET, accounts: [], data: Uint8Array.of(3, ...new Uint8Array(8).fill(1)) },
];

const keys = async (count: number) =>
  (await Promise.all(Array.from({ length: count }, () => generateKeyPairSigner()))).map((k) => k.address);

/**
 * A USDC opening's token tail (interface.rs, "The token tail"): the token program, the mint and the token vault
 * (created), then the payer's token account for a paid opening only. A free one (house, credit) pays nothing in.
 */
async function tail(currency: Currency, paid: boolean): Promise<Meta[]> {
  if (currency === "SOL") return [];
  const [vault, payer] = await keys(2);
  const free = [ro(P.SPL_TOKEN_PROGRAM_ID), ro(USDC_MINT), rw(vault)];
  return paid ? [...free, rw(payer)] : free;
}

const label = (c: Case) =>
  `${c.path}, ${c.currency}, ${"level" in c.subjects ? "level format (4 live prices)" : `${c.subjects.counters} counters`}`;
export const caseName = label;

const extra = async (s: Subjects) => (await keys("level" in s ? s.level : s.counters)).map(ro);
const withAfter = (built: Instruction, after: Meta[]): Instruction => ({
  ...built,
  accounts: [...(built.accounts ?? []), ...after],
});

/** Today's opening of a kind 19 campaign, its metric account the Cake: Codama's own argument size, zeroed. */
async function today(who: KeyPairSigner, which: Today, cake: Address, currency: Currency): Promise<Instruction> {
  const a = await stubAddresses(who.address);
  const head = [signer(who, true), which === "house_open_campaign" ? ro(a.config) : rw(a.config)];
  const middle = [rw(a.campaign), rw(a.vault), rw(a.question), ro(cake), ro(a.solUsdPrice)];
  const events = [ro(P.SYSTEM_PROGRAM_ID), ro(P.EVENT_AUTHORITY), ro(P.PROGRAM_ID)];
  const encoder = {
    user_open_campaign: getUserOpenCampaignInstructionDataEncoder(),
    user_open_with_credit: getUserOpenWithCreditInstructionDataEncoder(),
    house_open_campaign: getHouseOpenCampaignInstructionDataEncoder(),
  }[which];
  const credits = which === "user_open_with_credit" ? [rw(a.credits)] : [];
  const accounts = [
    ...head,
    ...credits,
    ...middle,
    ...events,
    ...(await tail(currency, which === "user_open_campaign")),
  ];
  return ix(accounts, new Uint8Array(encoder.fixedSize));
}

/** The instructions of one case, in the order a client sends them. */
export async function build(c: Case, who: KeyPairSigner): Promise<Instruction[]> {
  const operators = c.operators ? { operators: await keys(2) } : {};
  const after = await extra(c.subjects);
  if (c.path === "house_pot_open") {
    const built = await stubIx(stub("HousePotOpen"), who, operators);
    return [withAfter(built, [...after, ...(await tail(c.currency, false))])];
  }
  if (c.path === "pot_open paid" || c.path === "pot_open credit") {
    const origin = { origin: c.path === "pot_open paid" ? 0 : 1 };
    const built = await stubIx(stub("PotOpen"), who, origin);
    return [withAfter(built, [...after, ...(await tail(c.currency, c.path === "pot_open paid"))])];
  }
  const which = c.path.slice("kind 19 + ".length) as Today;
  const campaign = (await stubAddresses(who.address)).campaign;
  const cake = await P.cakePda(campaign);
  const create = await stubIx(stub("CakeCreate"), who, operators, { cake, campaign });
  return [withAfter(create, after), await today(who, which, cake, c.currency)];
}

/** The wire size of a legacy transaction carrying the compute budget and `ixs`, signed by its fee payer alone. */
export async function size(ixs: Instruction[], payer: KeyPairSigner): Promise<number> {
  const message = pipe(
    createTransactionMessage({ version: "legacy" }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: BLOCKHASH, lastValidBlockHeight: 0n }, m),
    (m) => appendTransactionMessageInstructions([...budget(), ...ixs], m),
  );
  const compiled = compileTransaction(message);
  // A compact-u16 count of signatures (one byte below 128), 64 bytes each, then the message.
  return 1 + 64 * Object.keys(compiled.signatures).length + compiled.messageBytes.length;
}

/** Every case of section 8.2: four paths and kind 19's three, two currencies, with and without operators, 0 to 10
 * counters and the level format. Operators exist only in the house's and the Cake's arguments. */
export function cases(): Case[] {
  const paths: Path[] = ["house_pot_open", "pot_open paid", "pot_open credit"];
  for (const t of ["user_open_campaign", "user_open_with_credit", "house_open_campaign"] as Today[])
    paths.push(`kind 19 + ${t}`);
  const subjects: Subjects[] = [...Array.from({ length: 11 }, (_, n) => ({ counters: n })), { level: 4 }];
  const all: Case[] = [];
  for (const path of paths)
    for (const currency of ["SOL", "USDC"] as Currency[])
      for (const operators of path.startsWith("pot_open") ? [false] : [false, true])
        for (const s of subjects) all.push({ path, currency, subjects: s, operators });
  return all;
}

/**
 * Sprint 46: kinds 9 and 10 through today's three openings, as the SDK builds them (its token tail for USDC): kind 9 on
 * the Clock sysvar, kind 10 on a vote account with its epoch. A question marker is 32 bytes whatever its key.
 */
export async function clockStakeOpenings(who: KeyPairSigner): Promise<{ name: string; ix: Instruction }[]> {
  const out: { name: string; ix: Instruction }[] = [];
  const metrics = {
    9: "SysvarC1ock11111111111111111111111111111111" as Address,
    10: "CcaHc2L43ZWjwCHART3oZoJvHLAe9hzT2DJNUpBzoTN1" as Address,
  };
  for (const kind of [9, 10] as const)
    for (const currency of ["SOL", "USDC"] as Currency[]) {
      const args = {
        id: 1n << 60n,
        kind,
        target: kind === 9 ? 530_000_000n : 300n,
        deadlineAt: 1_800_000_000n,
        epoch: kind === 10 ? 1_214n : 0n,
        expectedParamsVersion: 7,
        currency: currency === "USDC" ? Coin.Usdc : Coin.Sol,
      };
      const usdc = currency === "USDC" ? { mint: USDC_MINT } : undefined;
      const metricAccount = metrics[kind];
      const paid = { ...args, tier: P.Tier.Loaf, maxLamports: 10n ** 9n };
      const at = (path: Today) => `kind ${kind} + ${path}, ${currency}`;
      out.push({
        name: at("user_open_campaign"),
        ix: await buildOpenCampaign({ creator: who, args: paid, metricAccount, usdc }),
      });
      const credit = { ...args, tier: P.Tier.Loaf };
      out.push({
        name: at("user_open_with_credit"),
        ix: await buildOpenWithCredit({ creator: who, args: credit, metricAccount, usdc }),
      });
      out.push({
        name: at("house_open_campaign"),
        ix: await buildHouseOpenCampaign({ opener: who, args, metricAccount, usdc }),
      });
    }
  return out;
}
