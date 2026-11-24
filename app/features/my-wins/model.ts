/**
 * Purpose: "My wins" as pure values (Ronaldo, 2026-11-14: "uma aba My Wins onde o usuário tem todas as suas vitórias
 *          e dá para a tela de vitórias"): the wallet's paid wins, from the rows "My entries" already reads, newest
 *          first, each with what went in, what came back, the amount won and the multiple, as the Victory Screen
 *          counts them (victory/model.ts: strictly more back than in); and the page's figures: how many, the amount
 *          won per currency (never USDC units added to lamports) and the biggest win, the one "My entries" names.
 *          A win still waiting for its payout is not here yet: the Victory Screen opens on a paid win only.
 * Version: 0.2.0 (Sprint 47: a house demonstration never appears, QUESTION-FORMATS-SPEC section 7.9 rule 3)
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14; 47
 *
 * [PROP] A demonstration is a kind 19 campaign whose Cake names operators, and only the house opens one; the rows here
 * carry no Cake, so every kind 19 campaign the team opened is left out, a demonstration or not. A wallet's other kind
 * 19 wins show as any win.
 */
import { bestWinOf, winOf, type BestWin } from "@/features/my-entries/dashboard";
import type { Row } from "@/features/my-entries/model";
import type { Money } from "@/features/usdc/money";
import { enteredOf, multipleOf, netOf, receivedOf, sidesOf } from "@/features/victory/model";

export type WinItem = {
  row: Row;
  money: Money;
  /** "YES", "NO" or "YES and NO": the side or sides the wallet held. */
  sides: string;
  /** The campaign's answer, when the row knows it. */
  answer: "Yes" | "No" | null;
  entered: bigint;
  received: bigint;
  net: bigint;
  multiple: string;
  /** When the wallet's latest event there landed (its settlement, seconds); `null` when the node gave none. */
  at: bigint | null;
};

export type WinFigures = { count: number; won: Record<Money, bigint>; best: BestWin | null };

const newestFirst = (a: WinItem, b: WinItem) =>
  a.at === b.at ? 0 : a.at === null ? 1 : b.at === null ? -1 : a.at > b.at ? -1 : 1;

/** A row that may be a house demonstration (the [PROP] above): a kind 19 campaign the team opened. */
export const mayBeDemo = (row: Pick<Row, "sentence" | "team">): boolean =>
  row.team && row.sentence?.kind === "CakeAnswer";

/** The wallet's paid wins, newest first; never a house demonstration. */
export function winsOf(rows: readonly Row[]): WinItem[] {
  return rows
    .filter((row) => !mayBeDemo(row))
    .flatMap((row): WinItem[] => {
      const win = winOf(row);
      if (!win) return [];
      const answer = row.answer ?? row.ended?.outcome ?? null;
      return [
        {
          row,
          money: row.money ?? "SOL",
          sides: sidesOf(win),
          answer: answer === "Void" ? null : answer,
          entered: enteredOf(win),
          received: receivedOf(win),
          net: netOf(win),
          multiple: multipleOf(win),
          at: row.at ?? null,
        },
      ];
    })
    .sort(newestFirst);
}

/** How many wins, the amount won in each currency, and the biggest win. */
export function figuresOf(rows: readonly Row[], wins: readonly WinItem[]): WinFigures {
  const won: Record<Money, bigint> = { SOL: 0n, USDC: 0n };
  for (const w of wins) won[w.money] += w.net;
  return { count: wins.length, won, best: bestWinOf(rows.filter((row) => !mayBeDemo(row))) };
}
