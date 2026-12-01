/**
 * Purpose: the Victory Screen's pot card (Sprint 51; QUESTION-FORMATS-SPEC 1.0.6 sections 7.6, 7.9 and 14): the connected wallet's
 *          recent wins in a pot of several answers, for the site-wide notification (win-watch.tsx). The wallet's newest
 *          transactions (the same page of `getSignaturesForAddress` the campaigns' look reads, so the transactions are read once:
 *          `eventsIn` remembers a landed one) give its `PotEntrySettled` events; for each pot named, the read API's wallet-free
 *          route gives the pot (its winners, its settle mode, whether the house runs it). It is a win only when every answer the
 *          wallet was paid on is a winning one (a hedge never scores, §7.6), the pot settled as a split (one answer only and
 *          nobody right are nobody's win), the wallet came out ahead (a late entry on the right answer can be paid less than it
 *          put in) and the route says the pot is NO house demonstration: a demonstration, and a pot the route cannot tell about,
 *          is never announced (§7.9). Nothing sent to Brot names the wallet, and nothing sent names a pot the wallet settled in: the
 *          pots are found in the shared lists everyone asks (./pot-win-lists.ts), each settled entry under its OWN opening (an
 *          address can be asked again), and a pot judged "no win" is remembered for the tab's life, never asked twice.
 * Version: 0.2.1 (Sprint 54: a look let go on its last entry is not judged; 0.2.0, fix round: the shared lists, the opening of the entry, no `win=1`; 0.1.0)
 * Sprint:  51 (lane qw); 54
 */
import { eventKeyString, type DecodedEvent, type SolanaRpc } from "@brot/sdk/read";
import type { PotSummary } from "@brot/sdk/schemas";
import { eventsIn } from "@/features/my-entries/events-in";
import { stopped } from "@/features/my-entries/patient-rpc";
import { closedQuestion } from "@/features/pot/closed-model";
import { answerNames } from "@/features/pot/list-model";
import { moneyText } from "@/features/pot/model-parts";
import { WIN } from "./copy";
import { multipleOf } from "./model";
import { pruneAtLookStart, wasSeen } from "./seen";
import { listSignatures, type SignaturesOnce } from "./signatures";

const AT_ONCE = 4;
/** Pot wins announced in one look, newest first. */
export const POT_AT_MOST = 2;

/** One settled entry of the wallet in a pot: the answer, what it was paid, what it netted, and where and when it landed. */
export type PotPaid = {
  /** Where the entry settled (its event's key, pot, slot and answer): what the tab remembers an entry by. */
  id: string;
  pot: string;
  answer: number;
  back: bigint;
  net: bigint;
  slot: bigint;
  blockTime: bigint | null;
  /** The settlement's event (its transaction and instruction): what a shared link names (Sprint 52). */
  key: { signature: string; ix: number; inner: number };
};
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
/** The opening of the pot a settled entry belongs to (found in the shared lists), or `null` when they do not hold it yet. */
export type PotLookup = (entry: PotPaid) => Promise<PotSummary | null>;

/** The id a pot's win is flagged by in this browser: the pot AND its opening, so a later opening's win is its own. */
export const potSeenId = (pot: string, opening: number) => `${pot}:${opening}`;

/**
 * Settled entries judged "nothing to announce" for this wallet (no win, a hedge, a demonstration, a pot the page hides, a win already
 * seen), for the tab's life (memory only, by wallet): never resolved again, so each look reads only what is new.
 */
const NO_WIN = new Set<string>();
const noWinKey = (wallet: string, e: PotPaid) => `${wallet}:${e.id}`;
/** Forgets what the tab judged (a test's start). */
export const forgetNoWins = () => NO_WIN.clear();

const SETTLED = "PotEntrySettled";

/** The wallet's settled entries in these events. */
export function potPaidIn(events: readonly DecodedEvent[], wallet: string): PotPaid[] {
  return events.flatMap((e) =>
    e.name === SETTLED && e.data.baker === wallet
      ? [
          {
            id: `${eventKeyString(e.key)}:${e.data.pot as string}:${e.slot}:${e.data.answer}`,
            pot: e.data.pot as string,
            answer: e.data.answer,
            back: e.data.paid + e.data.turboPaid,
            net: e.data.net,
            slot: e.slot,
            blockTime: e.blockTime,
            key: { signature: e.key.signature, ix: e.key.ixIndex, inner: e.key.innerIndex },
          },
        ]
      : [],
  );
}

/**
 * The pots the wallet's newest transactions settled an entry in, newest first, and how many could not be read now. `listed` is the
 * wallet's newest signatures, listed once per look and shared with the campaigns' look.
 */
export async function paidPots(
  rpc: SolanaRpc,
  wallet: string,
  listed: SignaturesOnce = () => listSignatures(rpc, wallet),
): Promise<{ paid: PotPaid[]; missed: number }> {
  const signatures = (await listed()).filter((s) => s.err === null).map((s) => s.signature as string);
  const paid: PotPaid[] = [];
  let missed = 0;
  for (let i = 0; i < signatures.length; i += AT_ONCE) {
    // The wallet let go of the look (Sprint 53, red team L1): the rest of the page is not asked and counts as unread.
    if (stopped(rpc)) return { paid, missed: missed + signatures.length - i };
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
 * is false when a transaction could not be read, or a settled entry's opening is not in the shared lists yet: the caller looks
 * again soon). Each settled entry is placed under its own opening by `lookup`; a pot judged "no win" is remembered and never
 * resolved again in this tab. `shown` says whether the site shows this pot to the wallet at all (its format on, its sources
 * public: ../pot/gate.ts): a pot that is not shown is not announced.
 */
export async function findPotWins(
  read: { paid: readonly PotPaid[]; missed: number },
  wallet: string,
  lookup: PotLookup,
  shown: (p: PotSummary) => boolean,
  /** True once the look was let go of: no more lookups (Sprint 53, differential L6). */
  gone: () => boolean = () => false,
): Promise<PotLook> {
  pruneAtLookStart(); // Sprint 54, privacy L1: flags past 90 days go at the start of a look, even when no entry asks `wasSeen`
  const { paid, missed } = read;
  const wins: PotWin[] = [];
  let complete = missed === 0;
  const openings = new Map<string, { summary: PotSummary; entries: PotPaid[] }>();
  for (const entry of paid) {
    if (NO_WIN.has(noWinKey(wallet, entry))) continue;
    if (gone()) return { wins, complete: false };
    const found = await lookup(entry).catch(() => null);
    if (!found) {
      complete = false;
      continue;
    }
    const key = potSeenId(found.pot, found.opening);
    const held = openings.get(key) ?? { summary: found, entries: [] };
    held.entries.push(entry);
    openings.set(key, held);
  }
  // Let go while the LAST entry's lookup ran: that lookup answered null, so an opening would be judged on the entries placed before it
  // and remembered as "no win" for the tab (Sprint 54, the Sprint 53 delta red team's L5: a hedge announced as a win at the next look).
  if (gone()) return { wins, complete: false };
  for (const { summary, entries } of openings.values()) {
    if (wins.length >= POT_AT_MOST) break;
    const win =
      !wasSeen(potSeenId(summary.pot, summary.opening), wallet) && shown(summary) ? potWinOf(entries, summary) : null;
    if (win) wins.push(win);
    else for (const e of entries) NO_WIN.add(noWinKey(wallet, e));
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
    page: `/p/${win.pot}?opening=${win.opening}`,
  };
}
