/**
 * Purpose: the pot's list surfaces (Sprint 50; QUESTION-FORMATS-SPEC 1.0.5 sections 7.6, 7.9 and 14): the home's open
 *          questions and "Answered recently", My entries' own pot rows, and My wins' won ones, each a card linking to the
 *          pot's page, its answers in the question's own order with their money and never sorted. Each shows nothing, and
 *          reads nothing, while no pot format is on (./use-pot-lists.ts); a demonstration, and a pot the indexer cannot tell
 *          about, is never on My wins (`onWinSurface`); a wallet's rows are its own, from its own connection only, and built in the
 *          browser with the wallet in no URL (./use-own-pots.ts, ./own-pots.ts).
 * Version: 0.2.0 (Sprint 51: the wallet's rows without the wallet in a request path; 0.1.0)
 * Sprint:  50 (lane qw); 51
 */
"use client";

import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";

import type { PotSummary, PotWalletRow } from "@brot/sdk/schemas";

import { POT_COPY } from "./copy";
import { moneyText } from "./model";
import { cardOf, onWinSurface, rowCardOf, walletWon, type PotListCard } from "./list-model";
import { useOwnPots } from "./use-own-pots";
import { usePotLists } from "./use-pot-lists";

function Card({ card, children }: { card: PotListCard; children?: React.ReactNode }) {
  const body = (
    <>
      <p className="text-xs uppercase tracking-wide text-muted">
        {card.kind} · {card.stateWord}
      </p>
      {card.question ? (
        <p className="mt-1 text-sm" data-testid="guess-card">
          {card.question}
          {card.guessLine ? <span className="block text-muted">{card.guessLine}</span> : null}
        </p>
      ) : null}
      <ul className="mt-1 grid gap-0.5 text-sm">
        {card.answers.map((a) => (
          <li key={a.name} className="flex justify-between gap-3">
            <span className={a.winner ? "font-semibold" : ""}>{a.name}</span>
            <span className="num text-muted">{a.money}</span>
          </li>
        ))}
      </ul>
      {card.early ? <p className="mt-1 text-xs text-muted">{POT_COPY.decidedEarly}</p> : null}
      {card.demo ? <p className="mt-1 text-xs text-muted">{card.demo}</p> : null}
    </>
  );
  return (
    <li className="rounded-sm border border-line p-3" data-state={card.state}>
      {card.link === null ? (
        <div className="block">{body}</div>
      ) : (
        <Link href={card.link} className="block">
          {body}
        </Link>
      )}
      {children}
    </li>
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="panel mt-4" aria-label={title}>
    <h2 className="panel-head">{title}</h2>
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">{children}</ul>
  </section>
);

const cardsOf = (items: PotSummary[], now: bigint) =>
  items.map((p) => <Card key={`${p.pot}:${p.opening}`} card={cardOf(p, now)} />);

/** The home's two lists; nothing at all while every pot format is off or the lists are empty. */
export function PotsHome() {
  const { lists, shown } = usePotLists();
  if (!shown || (lists.open.length === 0 && lists.recent.length === 0)) return null;
  return (
    <>
      {lists.open.length > 0 ? <Section title={POT_COPY.lists.open}>{cardsOf(lists.open, lists.now)}</Section> : null}
      {lists.recent.length > 0 ? (
        <Section title={POT_COPY.lists.recent}>{cardsOf(lists.recent, lists.now)}</Section>
      ) : null}
    </>
  );
}

/** What a wallet put in and what reached it, once its entries are settled. */
const resultLine = (row: PotWalletRow) => {
  const usdc = row.currency === "Usdc";
  const text = (units: string) => `${moneyText(BigInt(units), usdc)} ${usdc ? "USDC" : "SOL"}`;
  return row.settled ? POT_COPY.result(text(row.put_in), text(row.received)) : POT_COPY.unsettled;
};

/** My entries: the connected wallet's own pot rows, and only those (built in the browser: ./use-own-pots.ts). */
export function PotsMine() {
  const { publicKey } = useWallet();
  const { rows, now, shown, truncated } = useOwnPots(publicKey?.toBase58() ?? null);
  if (!shown || rows.length === 0) return null;
  return (
    <Section title={POT_COPY.lists.mine}>
      {rows.map((row) => (
        <Card key={`${row.pot}:${row.opening}`} card={rowCardOf(row, now)}>
          <p className="mt-1 text-sm text-muted">{resultLine(row)}</p>
        </Card>
      ))}
      {truncated ? <p className="text-sm text-muted">{POT_COPY.lists.older}</p> : null}
    </Section>
  );
}

/** My wins: the wallet's won pots that the indexer says are no demonstration. */
export function PotsWins() {
  const { publicKey } = useWallet();
  const { rows, now, shown, truncated } = useOwnPots(publicKey?.toBase58() ?? null);
  const wins = rows.filter((row) => onWinSurface(row) && walletWon(row));
  if (!shown || wins.length === 0) return null;
  return (
    <Section title={POT_COPY.lists.wins}>
      {wins.map((row) => (
        <Card key={`${row.pot}:${row.opening}`} card={rowCardOf(row, now)}>
          <p className="mt-1 text-sm text-muted">{resultLine(row)}</p>
        </Card>
      ))}
      {truncated ? <p className="text-sm text-muted">{POT_COPY.lists.older}</p> : null}
    </Section>
  );
}
