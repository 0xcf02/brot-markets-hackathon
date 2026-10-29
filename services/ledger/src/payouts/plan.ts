/**
 * Purpose: a program's weekly batch (Sprint 31), generalized from the referral's (services/indexer/src/referral/
 *          batch.ts): what each wallet is owed per asset (earned.ts), each line sorted into one of three: held for a
 *          person when it can never be credited (credit.ts's static guard, or the injected `CreditCheck`'s simulation
 *          of a SOL line; for a voucher, a voucher account already at its nonce; for a USDC line, plan-usdc.ts's
 *          checks), carried when a SOL transfer would leave the wallet below the rent-exempt minimum for its size (read
 *          from the RPC at `finalized`, never a constant), sent otherwise. The BD's fixed pay is a USDC line (decision
 *          D, Ronaldo 2026-10-25). The weekly funding (funding.ts), **per batch** since the fix round, in SOL and in
 *          USDC. No batch while another of the program is open. It plans; it never signs, and it holds back no line for
 *          a cap (§9.4). The RPC's genesis hash is taken only as a base58 key of 32 bytes, and a plan carries its
 *          finalized slot and a NOT_AFTER time. Since Sprint 32, a statement computed from another cluster's indexer
 *          (its `genesis`) is refused before anything is planned. Since Sprint 33's fix round a voucher's nonce is its batch
 *          and its place in it (`voucherNonceOf`), never reused, so a reload can never load a line twice.
 * Version: 0.3.0 (Sprint 33: deterministic voucher nonces; 0.2.0, the statement's cluster)
 * Sprint:  31 (the payout pipeline); 32; 33
 */
import { address, isAddress } from "@solana/kit";
import { ACCOUNT_LEN, rentExemptMinimum, voucherAddress, type SolanaRpc } from "@brot/sdk/read";

import { clusterStampOf } from "../../../indexer/src/cluster";
import { staticRefusal, type CreditCheck } from "../../../indexer/src/referral/credit";
import type { Store } from "../store";
import { accountsOf } from "./accounts";
import { owedOf, type EarnedFile, type Owed } from "./earned";
import { fundingTerms, type Funding } from "./funding";
import { ledgerMark, nextBatch, openBatch } from "./ledger";
import { mintRefusal, sortUsdcLine, usdcAddresses, usdcBalanceOf } from "./plan-usdc";
import type { PayoutProgram } from "./programs";
import { TOKEN_ACCOUNT_LEN } from "./usdc";

export { FEE_PER_LINE } from "./programs";
/** A voucher line's nonce: its batch times 2^20, plus its place among the batch's owed lines [PROP]. */
export const voucherNonceOf = (batch: bigint, place: number): bigint => (batch << 20n) + BigInt(place);

export type { Funding, UsdcFunding } from "./funding";

export type Line = Owed & {
  idx: number;
  balance: bigint;
  /** A SOL line: the wallet's rent-exempt minimum; a USDC line: the rent of the token account it creates, or 0. */
  rentMin: bigint;
  /** A voucher line's nonce and account (`["voucher", baker, nonce]`); null otherwise. */
  nonce: bigint | null;
  voucher: string | null;
  /** A USDC line's receiving token account, and whether the transaction creates it; null and false otherwise. */
  tokenAccount: string | null;
  createAta: boolean;
};
export type Held = Line & { reason: string };
export type Plan = {
  program: PayoutProgram;
  batch: number;
  payer: string;
  genesis: string;
  statement: string;
  asOfSlot: string;
  rentMin: bigint;
  send: Line[];
  carried: Line[];
  held: Held[];
  checked: boolean;
  /** The SOL lines' total. */
  total: bigint;
  /** What this batch needs in SOL: its SOL lines, the fees and the rents (the payer's own minimum apart). */
  needed: bigint;
  funding: Funding;
  mark: string;
  /** The finalized slot at planning: the signer reads the payer's history back to it. */
  prepareSlot: bigint;
  /** After this Unix time the signer refuses the plan. */
  notAfter: number;
};

/** How long a plan may be signed after it is prepared, by default: a day. */
export const PLAN_VALID_SECONDS = 86_400;

/** A batch that must not be prepared, with the reason. */
export class BatchRefused extends Error {
  override name = "BatchRefused";
}

export type PlanOptions = {
  multisig: string;
  /** What the payer's other programs' open batches still need, in SOL and in USDC (prepare.ts reads their ledgers). */
  othersOutstanding?: bigint;
  othersOutstandingUsdc?: bigint;
  /** The cluster's USDC mint (config.ts, by the genesis hash): needed when a fixed pay is owed. */
  usdcMint?: string | null;
  timeoutMs?: number;
  canCredit?: CreditCheck;
  now?: number;
  validSeconds?: number;
};

export async function planBatch(
  rpc: SolanaRpc,
  ledger: Store,
  program: PayoutProgram,
  earned: EarnedFile,
  payer: string,
  options: PlanOptions,
): Promise<Plan> {
  const open = openBatch(ledger);
  if (open !== null) throw new BatchRefused(`batch ${open} is still open: record what landed, or cancel it`);
  const timeoutMs = options.timeoutMs ?? 20_000;
  const voucher = program.kind === "voucher";
  const mark = ledgerMark(ledger);
  const owed = owedOf(ledger, earned);
  const owedUsdc = owed.filter((o) => o.asset === "usdc");
  const mint = owedUsdc.length > 0 ? (options.usdcMint ?? null) : null;
  if (owedUsdc.length > 0 && mint === null) throw new BatchRefused("a fixed pay is owed in USDC: the mint is needed");
  const u =
    mint === null
      ? null
      : await usdcAddresses(
          payer,
          mint,
          owedUsdc.map((o) => o.wallet),
        );
  // A voucher's nonce from its batch and its place in it (Sprint 33's fix round): one line, one nonce, never reused.
  const batchNo = BigInt(nextBatch(ledger));
  const nonces = new Map(owed.map((o, i) => [o.wallet, voucherNonceOf(batchNo, i)]));
  const pdas = voucher
    ? await Promise.all(owed.map((o) => voucherAddress(address(o.wallet), nonces.get(o.wallet)!)))
    : [];
  const usdcKeys = u === null ? [] : [mint!, u.source, ...u.atas.values()];
  const accounts = await accountsOf(rpc, [payer, ...owed.map((o) => o.wallet), ...pdas, ...usdcKeys], timeoutMs);
  const refusedMint = mint === null ? null : mintRefusal(accounts.get(mint) ?? null);
  if (refusedMint !== null) throw new BatchRefused(refusedMint);
  const signal = () => AbortSignal.timeout(timeoutMs);
  const genesis = await rpc.getGenesisHash().send({ abortSignal: signal() });
  // The RPC's word goes into the plan the signer reads: only a base58 key of 32 bytes is taken.
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(genesis) || !isAddress(genesis))
    throw new BatchRefused("the RPC answered a genesis hash that is not 32 bytes in base58");
  // The RPC's cluster stamp (a fork's carries `fork:`, indexer/src/cluster.ts) against the statement's (Sprint 32).
  if ((await clusterStampOf(rpc, timeoutMs)) !== earned.genesis)
    throw new BatchRefused(
      "the statement was computed from another cluster's indexer than this RPC's: nothing planned",
    );
  const prepareSlot = BigInt(await rpc.getSlot({ commitment: "finalized" }).send({ abortSignal: signal() }));
  const rents = new Map<number, bigint>();
  const rentFor = async (size: number) =>
    rents.get(size) ?? rents.set(size, await rentExemptMinimum(rpc, size)).get(size)!;
  const rentMin = await rentFor(0);
  const voucherRent = voucher ? await rentFor(ACCOUNT_LEN.voucher) : 0n;
  const tokenRent = u === null ? 0n : await rentFor(TOKEN_ACCOUNT_LEN);
  const [send, carried, held]: [Line[], Line[], Held[]] = [[], [], []];
  for (const [i, o] of owed.entries()) {
    const account = accounts.get(o.wallet) ?? null;
    const [balance, rent] = [account?.lamports ?? 0n, await rentFor(account?.size ?? 0)];
    const line: Line = {
      ...o,
      idx: 0,
      balance,
      rentMin: rent,
      nonce: null,
      voucher: null,
      tokenAccount: null,
      createAta: false,
    };
    if (voucher) Object.assign(line, { nonce: nonces.get(o.wallet)!, voucher: pdas[i], rentMin: voucherRent });
    const refusal = staticRefusal(o.wallet, account, payer);
    if (refusal !== null) held.push({ ...line, reason: refusal });
    else if (o.asset === "usdc") {
      const ata = u!.atas.get(o.wallet)!;
      const s = sortUsdcLine(o.wallet, account, ata, accounts.get(ata) ?? null, mint!);
      const creates = "createAta" in s && s.createAta;
      Object.assign(line, { tokenAccount: s.tokenAccount, createAta: creates, rentMin: creates ? tokenRent : 0n });
      if ("held" in s) held.push({ ...line, reason: s.held });
      else send.push(line);
    } else if (voucher && accounts.get(pdas[i]!) !== null)
      held.push({ ...line, reason: `a voucher account already exists at nonce ${line.nonce}` });
    else if (!voucher && balance + o.amount < line.rentMin) carried.push(line);
    else send.push(line);
  }
  const usdcBalance = u === null ? 0n : usdcBalanceOf(accounts.get(u.source) ?? null, payer, mint!);
  if (usdcBalance === null) throw new BatchRefused("the payer's USDC account address holds another account");
  const terms = fundingTerms(ledger, program, nextBatch(ledger), {
    ...{ multisig: options.multisig, voucherRent, rentMin, payerBalance: accounts.get(payer)?.lamports ?? 0n },
    ...{ others: options.othersOutstanding ?? 0n, othersUsdc: options.othersOutstandingUsdc ?? 0n },
    usdc: u === null ? null : { mint: mint!, source: u.source, balance: usdcBalance },
  });
  // Each SOL line simulated only once this batch's own funding is there and the payer holds it beside its others.
  const solSend = send.filter((l) => l.asset === "sol");
  const checked = !voucher && options.canCredit !== undefined && solSend.length > 0 && terms.ready(send);
  const refused = checked ? await options.canCredit!(solSend) : new Map<string, string>();
  const isRefused = (l: Line) => l.asset === "sol" && refused.has(l.wallet);
  const credited = send.filter((l) => !isRefused(l));
  held.push(...send.filter(isRefused).map((l) => ({ ...l, reason: refused.get(l.wallet)! })));
  [...credited, ...carried, ...held].forEach((line, i) => (line.idx = i + 1));
  const funding = terms.of(credited);
  return {
    ...{ program, batch: terms.batch, payer, genesis, statement: earned.statement, asOfSlot: earned.as_of_slot },
    ...{ rentMin, send: credited, carried, held, checked, total: funding.total, needed: terms.neededFor(credited) },
    ...{ mark, prepareSlot, funding },
    notAfter: (options.now ?? Math.floor(Date.now() / 1_000)) + (options.validSeconds ?? PLAN_VALID_SECONDS),
  };
}
