/**
 * Purpose: where a USDC payout went (V5-PROGRAM-SPEC 1.0.10 §5.13, §6; Sprint 29b's open item 2, built in Sprint 37 lane
 *          s37a). The payout events name no destination, so the indexer reads the transaction's own token transfers:
 *          each SPL Token `TransferChecked` (instruction 12) the program made inside the instruction that emitted the
 *          event, matched to the event's recipient by address, its ATA for that mint or its escrow
 *          `["escrow", source, recipient, mint]` (the source the campaign, or the voucher). A payout held back
 *          (`PayoutReserved`, event 40) is recorded as reserved, with the token account it named; a release
 *          (`EscrowReleased`, event 42) as it was emitted; a voucher loaded in USDC by the transfer into its token vault
 *          `["vault_token", voucher]`. Each row is a chain fact of the transaction, so a rebuild writes it again.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import { getAddressEncoder, getBase58Encoder, getProgramDerivedAddress } from "@solana/kit";
import {
  accountKeysOf,
  ATA_PROGRAM_ID,
  escrowAddress,
  ReserveSource,
  SPL_TOKEN_PROGRAM_ID,
  vaultTokenAddress,
  type DecodedEvent,
  type RpcTransaction,
} from "@brot/sdk/read";

export type Transfer = { ixIndex: number; source: string; mint: string; destination: string; amount: bigint };
export type Payout = {
  ixIndex: number;
  innerIndex: number;
  role: string;
  source: string;
  recipient: string;
  mint: string | null;
  amount: string;
  destination: "ata" | "escrow" | "reserved";
  tokenAccount: string | null;
};
export type TokenRows = {
  payouts: Payout[];
  releases: DecodedEvent[];
  loads: { ixIndex: number; voucher: string; mint: string; amount: string }[];
};

const TRANSFER_CHECKED = 12;
const RESERVED_ROLE: Record<number, string> = {
  [ReserveSource.Entry]: "baker",
  [ReserveSource.CreatorShare]: "creator",
  [ReserveSource.Prize]: "opener",
  [ReserveSource.SponsorPrize]: "sponsor",
  [ReserveSource.SealedFee]: "sponsor",
};

/** Every `TransferChecked` of the SPL Token program among the transaction's inner instructions, by group. */
export function transfersOf(tx: RpcTransaction): Transfer[] {
  const keys = accountKeysOf(tx);
  const out: Transfer[] = [];
  for (const group of tx.meta?.innerInstructions ?? []) {
    for (const ix of group.instructions) {
      if (!("programIdIndex" in ix) || keys[ix.programIdIndex] !== SPL_TOKEN_PROGRAM_ID) continue;
      let data: Uint8Array;
      try {
        data = new Uint8Array(getBase58Encoder().encode(ix.data));
      } catch {
        continue;
      }
      if (data.length !== 10 || data[0] !== TRANSFER_CHECKED || ix.accounts.length < 4) continue;
      const amount = new DataView(data.buffer, data.byteOffset).getBigUint64(1, true);
      const [source, mint, destination] = ix.accounts.slice(0, 3).map((i) => keys[i]!);
      out.push({ ixIndex: Number(group.index), source: source!, mint: mint!, destination: destination!, amount });
    }
  }
  return out;
}

const encoder = getAddressEncoder();
async function ataOf(owner: string, mint: string): Promise<string> {
  const seeds = [encoder.encode(owner as never), encoder.encode(SPL_TOKEN_PROGRAM_ID), encoder.encode(mint as never)];
  return (await getProgramDerivedAddress({ programAddress: ATA_PROGRAM_ID, seeds }))[0];
}

/** Who a payout event pays: (role, wallet, part) for each part above zero, and the source of its escrow. */
function paidBy(event: DecodedEvent): { source: string; parts: [string, string, bigint][] } | null {
  switch (event.name) {
    case "EntrySettled":
      return { source: event.data.campaign, parts: [["baker", event.data.baker, event.data.amount]] };
    case "CreatorShareSettled": {
      const d = event.data;
      return {
        source: d.campaign,
        parts: [
          ["creator", d.creator, d.amount],
          ["co_creator", d.coCreator, d.coCreatorAmount],
        ],
      };
    }
    case "PrizeSettled":
      return { source: event.data.campaign, parts: [["opener", event.data.recipient, 1n]] };
    case "SponsorPrizeSettled":
      return { source: event.data.campaign, parts: [["sponsor", event.data.sponsor, event.data.prizeReturned]] };
    case "SealedFeeSettled":
      return { source: event.data.campaign, parts: [["sponsor", event.data.sponsor, event.data.refunded ? 1n : 0n]] };
    case "VoucherReclaimed":
      return { source: event.data.voucher, parts: [["loader", event.data.loadedBy, 1n]] };
    default:
      return null;
  }
}

/** The transaction's USDC payouts, releases and voucher loads; nothing for a SOL transaction. */
export async function tokenRows(tx: RpcTransaction, events: readonly DecodedEvent[]): Promise<TokenRows> {
  const rows: TokenRows = { payouts: [], releases: [], loads: [] };
  const transfers = transfersOf(tx);
  for (const event of events) {
    const [ixIndex, innerIndex] = [Number(event.key.ixIndex), Number(event.key.innerIndex)];
    if (event.name === "EscrowReleased") rows.releases.push(event);
    if (event.name === "PayoutReserved") {
      const d = event.data;
      const base = { ixIndex, innerIndex, source: d.campaign, mint: null, destination: "reserved" as const };
      const role = RESERVED_ROLE[d.source] ?? "unknown";
      if (d.amount > 0n)
        rows.payouts.push({
          ...base,
          role,
          recipient: d.recipient,
          amount: d.amount.toString(),
          tokenAccount: d.tokenAccount,
        });
      if (d.coCreatorAmount > 0n)
        rows.payouts.push({
          ...base,
          role: "co_creator",
          recipient: d.coCreator,
          amount: d.coCreatorAmount.toString(),
          tokenAccount: null,
        });
      continue;
    }
    const here = transfers.filter((t) => t.ixIndex === ixIndex);
    if (here.length === 0) continue;
    if (event.name === "VoucherLoaded") {
      const vault = await vaultTokenAddress(event.data.voucher);
      const load = here.find((t) => t.destination === vault);
      if (load)
        rows.loads.push({ ixIndex, voucher: event.data.voucher, mint: load.mint, amount: load.amount.toString() });
      continue;
    }
    const paid = paidBy(event);
    for (const [role, wallet, part] of paid?.parts ?? []) {
      if (part === 0n) continue;
      for (const t of here) {
        const escrow = await escrowAddress(paid!.source as never, wallet as never, t.mint as never);
        const destination =
          t.destination === escrow ? "escrow" : t.destination === (await ataOf(wallet, t.mint)) ? "ata" : null;
        if (!destination) continue;
        rows.payouts.push({
          ...{ ixIndex, innerIndex, role, source: paid!.source, recipient: wallet, mint: t.mint },
          ...{ amount: t.amount.toString(), destination, tokenAccount: t.destination },
        });
        break;
      }
    }
  }
  return rows;
}
