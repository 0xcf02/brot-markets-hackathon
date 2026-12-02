/**
 * Purpose: "My wins" as pure values (Ronaldo, 2026-11-14: "uma aba My Wins onde o usuário tem todas as suas vitórias
 *          e dá para a tela de vitórias"): the wallet's paid wins, from the rows "My entries" already reads, newest
 *          first, each with what went in, what came back, the amount won and the multiple, as the Victory Screen
 *          counts them (victory/model.ts: strictly more back than in); and the page's figures: how many, the amount
 *          won per currency (never USDC units added to lamports) and the biggest win, the one "My entries" names.
 *          A win still waiting for its payout is not here yet: the Victory Screen opens on a paid win only.
 * Version: 0.3.1 (Sprint 54: a house opening of kinds 9 to 18 is hidden; 0.3.0, Sprint 49: a closed row's answers by name and its `house_demo` from the indexer's item; 0.2.0, Sprint 47: a house demonstration never appears, QUESTION-FORMATS-SPEC section 7.9 rule 3)
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14; 47
 *
 * A demonstration is a kind 19 campaign whose Cake carries the house-demonstration flag; the page reads each kind 19
 * win's flag from the read API's Cake route (./demo-flags.ts) [ORCH 2026-11-24], and a kind 19 win is listed only once
 * its flag says it is none.
 */
import { bestWinOf, winOf, type BestWin } from "@/features/my-entries/dashboard";
import type { Row } from "@/features/my-entries/model";
import type { Money } from "@/features/usdc/money";
import { kindAnswers } from "@/features/cake/view";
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

/** Each kind 19 campaign's house-demonstration flag, from its Cake; absent while unknown. */
export type DemoFlags = ReadonlyMap<string, boolean>;

/**
 * A row not known to be anything but a house demonstration: a kind 19 row, or one whose kind is not known (no sentence),
 * until the Cake route says otherwise (section 7.9, rule 3; red team M1: a null sentence does not escape).
 */
export const hiddenDemo = (
  row: Pick<Row, "sentence" | "campaign"> & Pick<Partial<Row>, "houseDemo" | "houseKind">,
  demos?: DemoFlags,
): boolean => {
  // Sprint 54 (red team M1): a house opening of kinds 9 to 18 is a demonstration by its origin and kind, whatever any flag says.
  if (row.houseKind) return true;
  // Sprint 49: a closed row whose item says it (`house_demo` true or false, never null) needs no Cake route.
  if (row.sentence && typeof row.houseDemo === "boolean") return row.houseDemo;
  // Without the page's flags (`demos` absent), every kind 19 row is hidden and a row of no known kind shown.
  if (!demos) return row.sentence?.kind === "CakeAnswer";
  return (row.sentence === null || row.sentence?.kind === "CakeAnswer") && demos.get(row.campaign) !== false;
};

/** The wallet's paid wins, newest first; never a house demonstration. */
export function winsOf(rows: readonly Row[], demos?: DemoFlags): WinItem[] {
  return rows
    .filter((row) => !hiddenDemo(row, demos))
    .flatMap((row): WinItem[] => {
      const win = winOf(row);
      if (!win) return [];
      const answer = row.answer ?? row.ended?.outcome ?? null;
      return [
        {
          row,
          money: row.money ?? "SOL",
          sides: sidesOf(win, row.answers ?? kindAnswers(row.sentence?.kind ?? "")),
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
export function figuresOf(rows: readonly Row[], wins: readonly WinItem[], demos?: DemoFlags): WinFigures {
  const won: Record<Money, bigint> = { SOL: 0n, USDC: 0n };
  for (const w of wins) won[w.money] += w.net;
  return { count: wins.length, won, best: bestWinOf(rows.filter((row) => !hiddenDemo(row, demos))) };
}
