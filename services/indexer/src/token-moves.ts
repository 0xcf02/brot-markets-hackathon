/**
 * Purpose: where a USDC payout went (V5-PROGRAM-SPEC 1.0.10 §5.13, §6; Sprint 29b's open item 2, built in Sprint 37 lane
 *          s37a). The payout events name no destination, so the indexer reads the transaction's own token transfers
 *          (token-transfers.ts). Since the fix round (the red team's 4) a transfer counts for a payout only when the
 *          program itself made it: its source is the payout source's token vault (`["vault_token", campaign]`, a
 *          SealedFee's, or a voucher's: only the program signs for them), it sits inside the instruction that emitted
 *          the event, before the event and after the program's previous event there; a wrapping program's transfers
 *          are ignored. Its destination is then matched by address to the recipient's ATA for the vault's mint or its
 *          escrow `["escrow", source, recipient, mint]`. An entry's part is its amount plus its Turbo (the red team's 5).
 *          A payout held back (`PayoutReserved`, event 40) is recorded as reserved, with the token account it named; a
 *          release (`EscrowReleased`, event 42) as it was emitted; a voucher loaded in USDC by the transfer into its
 *          token vault. Each row is a chain fact of the transaction, so a rebuild writes it again.
 *          Since Sprint 50's fix round a pot's three paying events are read the same way (its token vault is the source).
 * Version: 0.3.0 (Sprint 50's fix round: a pot's payouts; 0.2.0, Sprint 37's fix round: the program's own transfers only)
 * Sprint:  37 (lane s37a); 50
 */
import {
  escrowAddress,
  ReserveSource,
  sealedFeeAddress,
  vaultTokenAddress,
  type DecodedEvent,
  type RpcTransaction,
} from "@brot/sdk/read";

import { ataOf, transfersOf, type Transfer } from "./token-transfers";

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

const RESERVED_ROLE: Record<number, string> = {
  [ReserveSource.Entry]: "baker",
  [ReserveSource.CreatorShare]: "creator",
  [ReserveSource.Prize]: "opener",
  [ReserveSource.SponsorPrize]: "sponsor",
  [ReserveSource.SealedFee]: "sponsor",
};

const NONE = "11111111111111111111111111111111";

type Paid = { source: string; vault: string; parts: [string, string, bigint][] };

/** Who a payout event pays: (role, wallet, part) for each part above zero, its escrow's source and its vault. */
async function paidBy(event: DecodedEvent): Promise<Paid | null> {
  const of = async (source: string, parts: Paid["parts"], holder = source) => ({
    source,
    parts,
    vault: await vaultTokenAddress(holder as never),
  });
  switch (event.name) {
    case "EntrySettled": {
      const d = event.data;
      return of(d.campaign, [["baker", d.baker, d.amount + d.turboAmount]]);
    }
    case "CreatorShareSettled": {
      const d = event.data;
      return of(d.campaign, [
        ["creator", d.creator, d.amount],
        ["co_creator", d.coCreator, d.coCreatorAmount],
      ]);
    }
    case "PrizeSettled":
      return of(event.data.campaign, [["opener", event.data.recipient, 1n]]);
    case "SponsorPrizeSettled":
      return of(event.data.campaign, [["sponsor", event.data.sponsor, event.data.prizeReturned]]);
    case "SealedFeeSettled": {
      const d = event.data;
      const holder = await sealedFeeAddress(d.campaign, d.sponsor);
      return of(d.campaign, [["sponsor", d.sponsor, d.refunded ? 1n : 0n]], holder);
    }
    case "VoucherReclaimed":
      return of(event.data.voucher, [["loader", event.data.loadedBy, 1n]]);
    // A pot's USDC lives in its own token vault (`["vault_token", pot]`) and its payouts name their payee as a campaign's
    // do, so the same rows say where each went, the escrow route included (Sprint 50's fix round, red team RT-0).
    case "PotEntrySettled": {
      const d = event.data;
      return of(d.pot, [["baker", d.baker, d.paid + d.turboPaid]]);
    }
    case "PotCreatorShareSettled":
      return of(event.data.pot, [["creator", event.data.creator, event.data.share]]);
    case "PotPrizeSettled": {
      const d = event.data;
      return of(d.pot, [[d.sponsor === NONE ? "opener" : "sponsor", d.recipient, 1n]]);
    }
    default:
      return null;
  }
}

/** The transfers the program made for `event`: in its instruction, after its previous event there, before it. */
function windowOf(transfers: readonly Transfer[], events: readonly DecodedEvent[], event: DecodedEvent) {
  const [ix, inner] = [Number(event.key.ixIndex), Number(event.key.innerIndex)];
  const earlier = events
    .filter((e) => Number(e.key.ixIndex) === ix && Number(e.key.innerIndex) < inner)
    .map((e) => Number(e.key.innerIndex));
  const after = earlier.length > 0 ? Math.max(...earlier) : -1;
  return transfers.filter((t) => t.ixIndex === ix && t.innerIndex > after && t.innerIndex < inner);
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
      if (d.coCreatorAmount > 0n) {
        const co = { role: "co_creator", recipient: d.coCreator, amount: d.coCreatorAmount.toString() };
        rows.payouts.push({ ...base, ...co, tokenAccount: null });
      }
      continue;
    }
    const here = windowOf(transfers, events, event);
    if (here.length === 0) continue;
    if (event.name === "VoucherLoaded") {
      const vault = await vaultTokenAddress(event.data.voucher);
      const load = here.find((t) => t.destination === vault);
      if (load)
        rows.loads.push({ ixIndex, voucher: event.data.voucher, mint: load.mint, amount: load.amount.toString() });
      continue;
    }
    const paid = await paidBy(event);
    if (!paid) continue;
    const own = here.filter((t) => t.source === paid.vault);
    for (const [role, wallet, part] of paid.parts) {
      if (part === 0n) continue;
      for (const t of own) {
        const escrow = await escrowAddress(paid.source as never, wallet as never, t.mint as never);
        const destination =
          t.destination === escrow ? "escrow" : t.destination === (await ataOf(wallet, t.mint)) ? "ata" : null;
        if (!destination) continue;
        rows.payouts.push({
          ...{ ixIndex, innerIndex, role, source: paid.source, recipient: wallet, mint: t.mint },
          ...{ amount: t.amount.toString(), destination, tokenAccount: t.destination },
        });
        break;
      }
    }
  }
  return rows;
}
