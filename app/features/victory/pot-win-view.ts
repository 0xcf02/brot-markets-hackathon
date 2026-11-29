/**
 * Purpose: a pot's win as the Victory Screen takes it (QUESTION-FORMATS-SPEC 1.0.6 sections 7.6, 7.9 and 14; Sprint 52, carried from 51: the
 *          dialog and the share image for a pot, where only the notification existed): the connected wallet's own paid win in a pot of
 *          several answers (./pot-wins.ts `potWinOf`: every answer it was paid on a winning one, the pot a split, more back than in, no
 *          house demonstration) in the campaigns' own screen (./present.ts `winView`), with the answers it held for its sides, the winning
 *          answers for the result, the pot's own tile and its page. Nothing here names a wallet. A settlement is shareable by link only when
 *          the wallet has one settled entry in the pot (the link names one settlement, and its card shows what the read API sums for the wallet in the whole opening, every answer it entered: its own money and its Turbo, never a voucher part): with several
 *          the dialog and its picture are the wallet's own, and no link says more than the one entry could. Pure, so a test reads it.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import type { PotSummary } from "@brot/sdk/schemas";

import { answerNames } from "@/features/pot/list-model";
import type { Win } from "./model";
import type { WinCampaign, WinView } from "./present";
import { potSeenId, type PotPaid, type PotWin } from "./pot-wins";

/** [PROP] The pot's tile on the receipt and the card: a letter and a name for "a question with several answers". */
/** [PROP] One short line in a pot's share panel: a posted picture stays public (privacy L3). */
export const POT_SHARE_NOTE = "A picture you share stays public.";

export const POT_TILE = { letter: "Q", label: "Question" } as const;

/** "A", "A and B", "A, B and C". */
export const listed = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** Whether a settled entry belongs to this opening: its settlement fell between the opening and the close (never without a time). */
export function settledInOpening(
  e: Pick<PotPaid, "blockTime">,
  p: Pick<PotSummary, "opens_at" | "closed_at">,
): boolean {
  if (e.blockTime === null) return false;
  const closed = p.closed_at === null || p.closed_at === undefined ? null : BigInt(p.closed_at);
  return e.blockTime >= BigInt(p.opens_at) && (closed === null || e.blockTime <= closed);
}

export type PotWinScreen = {
  win: Win;
  campaign: WinCampaign;
  question: string;
  /** The pot's page with its opening: where the screen's link and a shared win point. */
  page: string;
  /** What the browser remembers the win by: the pot and its opening (./pot-wins.ts `potSeenId`). */
  seenId: string;
  /** What the pot changes in the campaign's view: its tile, and the winning answers as the result. */
  refine: (view: WinView) => WinView;
};

/** The screen of `win` in `p`, from the settled entries it was read from. */
export function potWinScreen(win: PotWin, p: PotSummary, entries: readonly PotPaid[]): PotWinScreen {
  const names = answerNames(p.names, p.pools.length);
  const called = (i: number) => names[i] ?? `Answer ${i + 1}`;
  // A typed guess has no answers (Sprint 52): the wallet held its guess, and the winners are the closest guesses.
  const guess = p.names?.format === "Guess";
  const held = guess ? "Your guess" : listed(win.answers.map(called));
  const winning = guess ? "The closest guesses" : listed((p.winners ?? []).map(called));
  const mine = entries.filter((e) => e.pot === p.pot);
  const times = mine.flatMap((e) => (e.blockTime === null ? [] : [e.blockTime]));
  const shown: Win = {
    put: { yes: win.back - win.net, no: 0n, turbo: 0n, voucher: 0n },
    back: { amount: win.back, turbo: 0n },
    settledAt: times.length > 0 ? times.reduce((a, b) => (a > b ? a : b)) : null,
    // One settlement a link may name; with several entries none does (module documentation).
    ...(mine.length === 1 ? { key: mine[0]!.key } : {}),
  };
  const campaign: WinCampaign = {
    id: BigInt(win.opening),
    money: win.usdc ? "USDC" : "SOL",
    kind: "CakeAnswer",
    outcome: "YES",
    pot: p.pools.reduce((sum, v) => sum + BigInt(v), 0n) + BigInt(p.prize_lamports),
    resolvedAt: p.resolved_at ? BigInt(p.resolved_at) : 0n,
    demo: false,
    answers: { yes: held, no: held },
  };
  const tile = { letter: POT_TILE.letter, label: POT_TILE.label };
  return {
    win: shown,
    campaign,
    question: win.question,
    page: `/p/${win.pot}?opening=${win.opening}`,
    seenId: potSeenId(win.pot, win.opening),
    refine: (view) => ({
      ...view,
      tile,
      shareNote: POT_SHARE_NOTE,
      outcomeWord: winning,
      card: { ...view.card, kind: tile, outcomeWord: winning },
    }),
  };
}
