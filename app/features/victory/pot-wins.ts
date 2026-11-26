/**
 * Purpose: the Victory Screen's pot card (Sprint 51; QUESTION-FORMATS-SPEC 1.0.6 sections 7.6, 7.9 and 14): the connected wallet's
 *          recent wins in a pot of several answers, for the site-wide notification (win-watch.tsx). The wallet's newest
 *          transactions (the same page of `getSignaturesForAddress` the campaigns' look reads, so the transactions are read once:
 *          `eventsIn` remembers a landed one) give its `PotEntrySettled` events; for each pot named, the read API's wallet-free
 *          route gives the pot (its winners, its settle mode, whether the house runs it). It is a win only when every answer the
 *          wallet was paid on is a winning one (a hedge never scores, §7.6), the pot settled as a split (one answer only and
 *          nobody right are nobody's win), the wallet came out ahead (a late entry on the right answer can be paid less than it
 *          put in) and the route says the pot is NO house demonstration: a demonstration, and a pot the route cannot tell about,
 *          is never announced (§7.9). Nothing sent to Brot names the wallet: the route is asked for a pot's address alone.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { address } from "@solana/kit";
import type { DecodedEvent, SolanaRpc } from "@brot/sdk/read";
import type { PotSummary } from "@brot/sdk/schemas";

import { eventsIn } from "@/features/my-entries/events-in";
import { closedQuestion } from "@/features/pot/closed-model";
import { answerNames } from "@/features/pot/list-model";
import { ApiError } from "@/lib/api-client";
import { potApi } from "@/lib/api-pots";
import { moneyText } from "@/features/pot/model-parts";
import { WIN } from "./copy";
import { multipleOf } from "./model";
import { wasSeen } from "./seen";

const PAGE = 20;
const AT_ONCE = 4;
/** Pot wins announced in one look, newest first. */
export const POT_AT_MOST = 2;

/** One settled entry of the wallet in a pot: the answer, what it was paid, and what it netted. */
export type PotPaid = { pot: string; answer: number; back: bigint; net: bigint };
export type PotWin = {
  pot: string;
  opening: number;
  answers: number[];
  back: bigint;
  net: bigint;
  usdc: boolean;
  question: string;
};
export type PotLook = { wins: PotWin[]; complete: boolean };
/** The pot at an address (its newest opening), or `null` when the read API has none. */
export type PotLookup = (pot: string) => Promise<PotSummary | null>;

const SETTLED = "PotEntrySettled";

/** The wallet's settled entries in these events. */
export function potPaidIn(events: readonly DecodedEvent[], wallet: string): PotPaid[] {
  return events.flatMap((e) =>
    e.name === SETTLED && e.data.baker === wallet
      ? [{ pot: e.data.pot as string, answer: e.data.answer, back: e.data.paid + e.data.turboPaid, net: e.data.net }]
      : [],
  );
}

/** The pots the wallet's newest transactions settled an entry in, newest first, and how many could not be read now. */
export async function paidPots(rpc: SolanaRpc, wallet: string): Promise<{ paid: PotPaid[]; missed: number }> {
  const listed = await rpc.getSignaturesForAddress(address(wallet), { limit: PAGE, commitment: "confirmed" }).send();
  const signatures = listed.filter((s) => s.err === null).map((s) => s.signature as string);
  const paid: PotPaid[] = [];
  let missed = 0;
  for (let i = 0; i < signatures.length; i += AT_ONCE) {
    const batch = signatures.slice(i, i + AT_ONCE);
    const read = await Promise.all(batch.map((signature) => eventsIn(rpc, signature)));
    for (const events of read) {
      if (!events) missed += 1;
      else paid.push(...potPaidIn(events, wallet));
    }
  }
  return { paid, missed };
}

/** The wallet's win in the pot `p` from its settled entries there, or `null` (module documentation: the rules). */
export function potWinOf(entries: readonly PotPaid[], p: PotSummary): PotWin | null {
  const winners = p.winners ?? [];
  const mine = entries.filter((e) => e.pot === p.pot);
  const back = mine.reduce((sum, e) => sum + e.back, 0n);
  const net = mine.reduce((sum, e) => sum + e.net, 0n);
  if (mine.length === 0 || p.house_demo !== false || p.settle_mode !== "Split" || p.void_reason || p.cancelled)
    return null;
  if (winners.length === 0 || !mine.every((e) => winners.includes(e.answer)) || back <= 0n || net <= 0n) return null;
  return {
    pot: p.pot,
    opening: p.opening,
    answers: [...new Set(mine.map((e) => e.answer))].sort((a, b) => a - b),
    back,
    net,
    usdc: p.currency === "Usdc",
    question: closedQuestion(p, answerNames(p.names, p.pools.length)),
  };
}

/**
 * The newest pot wins `wallet` has not seen in this browser, at most `POT_AT_MOST`, and whether the look was whole (`complete`
 * is false when a transaction could not be read, or a pot is not in the read API yet: the caller looks again soon). `shown` says
 * whether the site shows this pot to the wallet at all (its format on, its sources public: ../pot/gate.ts): a pot that is not
 * shown is neither read for nor announced.
 */
export async function findPotWins(
  read: { paid: readonly PotPaid[]; missed: number },
  wallet: string,
  lookup: PotLookup,
  shown: (p: PotSummary) => boolean,
): Promise<PotLook> {
  const { paid, missed } = read;
  const wins: PotWin[] = [];
  let complete = missed === 0;
  for (const pot of [...new Set(paid.map((e) => e.pot))]) {
    if (wins.length >= POT_AT_MOST) break;
    if (wasSeen(pot, wallet)) continue;
    const found = await lookup(pot).catch(() => null);
    if (!found) {
      complete = false;
      continue;
    }
    if (!shown(found)) continue;
    const win = potWinOf(paid, found);
    if (win) wins.push(win);
  }
  return { wins, complete };
}

/**
 * The notification of a pot win, in the campaigns' own words (./copy.ts: "You won +<net>" and "<multiple> what you put in ·
 * <question>"): the net in the pot's own money, the multiple of what the wallet put in, and the closed pot's page for that opening.
 */
export function potToastOf(win: PotWin): { title: string; description: string; page: string } {
  const put = win.back - win.net;
  const multiple = multipleOf({
    put: { yes: put, no: 0n, turbo: 0n, voucher: 0n },
    back: { amount: win.back, turbo: 0n },
    settledAt: null,
    key: { signature: "", ix: 0, inner: 0 },
  });
  return {
    title: WIN.toastTitle(`+${moneyText(win.net, win.usdc)} ${win.usdc ? "USDC" : "SOL"}`),
    description: WIN.toastText(multiple, win.question),
    page: `/p/${win.pot}?opening=${win.opening}&win=1`,
  };
}

/** The read API's lookup: the pot's route (the address alone), `null` for no such pot (a 404); any other failure throws. */
export const potLookup: PotLookup = async (pot) => {
  try {
    return await potApi.getPot(pot);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
};
