/**
 * Purpose: a creator share paid by the campaign's close (the Sprint 12 security review, M1). A share the program kept
 *          in the vault (the creator's wallet was empty) is paid to the creator by `close_campaign` with the rents when
 *          the creator is the rent payer, which an opener always is; that close emits only `CampaignClosed`, so no
 *          `CreatorShareSettled` ever names it. For each campaign this wallet closed as rent payer with no
 *          `CreatorShareSettled` for it, the campaign's own history is read: a `CampaignFinalized` with a share
 *          (`from_pot + from_fee`, the stored share) and no `CreatorShareSettled` at all means the share left with the
 *          close. Received is still read only from the program's events.
 * Version: 0.2.0 (read only where a share can have been left, and each close once; 0.1.0, Sprint 12)
 * Sprint:  12 (site: my entries and campaign states)
 *
 * Bounded: the campaign's last 100 transactions; a campaign whose finalize lies further back is left out (shown less,
 * never more). The program could say it itself at its next upgrade, with a `CreatorShareSettled` from the close.
 * Not read at all where the program pays no creator share (`CreatorShareNotDue`, settle_creator_share.rs): a campaign
 * whose opening event says a team key opened it, and one whose prize or opening fee came back to this wallet (a
 * one-sided pot, a refund, a void). Ronaldo's team key spent 85 s here on three team campaigns (2026-10-20). A close
 * never changes, so each answer read in full is kept for the page's life and a refresh does not read it again.
 */
import { address } from "@solana/kit";
import { Origin, type DecodedEvent, type SolanaRpc } from "@brot/sdk/read";

import { eventsIn } from "./events-in";

const AT_ONCE = 4;
/** Each close's answer, read in full: `wallet:campaign:close signature` → the share it paid (0 for none). */
const KNOWN = new Map<string, bigint>();
const KEEP = 500;

type Closed = Extract<DecodedEvent, { name: "CampaignClosed" }>;

/**
 * The campaigns where no creator share can exist: a team key's free opening (origin House), any opening with a share
 * of 0 (a team key's paid one, Sprint 23), or a prize or opening fee returned to `wallet`.
 */
function noShare(wallet: string, events: readonly DecodedEvent[]): Set<string> {
  return new Set(
    events.flatMap((e) =>
      (e.name === "CampaignOpened" && (e.data.origin === Origin.House || e.data.creatorShareBps === 0)) ||
      (e.name === "PrizeSettled" &&
        e.data.recipient === wallet &&
        e.data.prizeReturned + e.data.openingFeeReturned > 0n)
        ? [e.data.campaign]
        : [],
    ),
  );
}

/** The share `campaign`'s close paid, from its own last 100 transactions; `complete` once every one read back. */
async function leftWithClose(rpc: SolanaRpc, campaign: string): Promise<{ share: bigint; complete: boolean }> {
  const sigs = await rpc.getSignaturesForAddress(address(campaign), { limit: 100, commitment: "confirmed" }).send();
  const landed = sigs.filter((s) => s.err === null).map((s) => s.signature as string);
  const found: DecodedEvent[] = [];
  let complete = true;
  for (let i = 0; i < landed.length; i += AT_ONCE) {
    const batch = await Promise.all(landed.slice(i, i + AT_ONCE).map((sig) => eventsIn(rpc, sig)));
    for (const list of batch) {
      if (list === null) complete = false;
      found.push(...(list ?? []).filter((e) => (e.data as { campaign?: string }).campaign === campaign));
    }
  }
  if (found.some((e) => e.name === "CreatorShareSettled")) return { share: 0n, complete };
  const finalized = found.find((e) => e.name === "CampaignFinalized");
  if (finalized?.name !== "CampaignFinalized") return { share: 0n, complete };
  return { share: finalized.data.fromPot + finalized.data.fromFee, complete };
}

/** The share each closed campaign paid `wallet` with its close, by campaign address. */
export async function sharesPaidAtClose(
  rpc: SolanaRpc,
  wallet: string,
  events: readonly DecodedEvent[],
): Promise<Map<string, bigint>> {
  const settled = new Set(
    events.flatMap((e) => (e.name === "CreatorShareSettled" && e.data.creator === wallet ? [e.data.campaign] : [])),
  );
  const none = noShare(wallet, events);
  const closes = new Map<string, Closed>();
  for (const e of events) {
    if (e.name !== "CampaignClosed" || e.data.rentPayer !== wallet) continue;
    if (!settled.has(e.data.campaign) && !none.has(e.data.campaign)) closes.set(e.data.campaign, e);
  }
  const paid = new Map<string, bigint>();
  for (const [campaign, close] of closes) {
    const key = `${wallet}:${campaign}:${close.key.signature}`;
    let share = KNOWN.get(key);
    if (share === undefined) {
      const read = await leftWithClose(rpc, campaign);
      share = read.share;
      if (read.complete) {
        if (KNOWN.size >= KEEP) KNOWN.delete(KNOWN.keys().next().value as string);
        KNOWN.set(key, share);
      }
    }
    if (share > 0n) paid.set(campaign, share);
  }
  return paid;
}
