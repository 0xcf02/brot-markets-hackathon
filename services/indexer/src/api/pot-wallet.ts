/**
 * Purpose: a wallet's pot entries and one shared pot win as read routes (`/api/v1/wallets/:address/pot-entries` and
 *          `/api/v1/pot-wins/:key`; QUESTION-FORMATS-SPEC 1.0.5 sections 7.6, 7.7 and 9; Sprint 50, lane qs [PROP: shapes in
 *          ./pot-shapes-detail.ts]), read only from the `pots` and `pot_entries` tables. A wallet's rows are one per pot
 *          opening it entered, newest first by its first entry there, paged by the cursor `wallet-pages.ts` gives its own
 *          (the entry's `<slot>:<signature>:<instruction>:<inner>`): each answer it entered with its money, what its
 *          settlement paid and its net result; over all its answers what it put in (its own money, a voucher-funded stake
 *          not), what reached it and the difference once every entry is settled. A shared win is named by the settlement
 *          of one entry (`<signature>.<instruction>.<inner>`, its `PotEntrySettled`); it answers only when the wallet's
 *          settlements in that pot opening paid it more than it put in (the Victory Screen's rule), the pot is closed and
 *          the indexer knows it is no house demonstration (`house_demo` false: a demonstration, and one it cannot tell,
 *          is a 404, section 7.9). The answer never names the wallet, and no route serves a wallet's Crumbs, a USD value
 *          or a ranking point (section 7.6: "nothing shows a wallet's Crumbs to anyone else").
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the pot)
 */
import type { Store } from "../db/store";
import { hasPots, potRowOf, summaryOf, type PotRow } from "./pots";
import type { PotWalletRow, PotWin } from "./pot-shapes-detail";
import { freshness } from "./queries";
import { Refusal } from "./refusal";
import { cursorText, type Cursor, type WalletPage } from "./wallet-pages";

type EntryRow = {
  pot: string;
  opening: number;
  answer: number;
  amount: string;
  turbo: string;
  voucher: string;
  joins: number;
  first_slot: number;
  first_signature: string;
  first_ix: number;
  first_inner: number;
  last_slot: number;
  settled: number;
  paid: string | null;
  turbo_paid: string | null;
  net: string | null;
};

const compare = (a: Cursor, b: Cursor): number =>
  a.slot - b.slot ||
  (a.signature < b.signature ? -1 : a.signature > b.signature ? 1 : 0) ||
  a.ix - b.ix ||
  a.inner - b.inner;

const firstOf = (e: EntryRow): Cursor => ({
  ...{ slot: e.first_slot, signature: e.first_signature },
  ...{ ix: e.first_ix, inner: e.first_inner },
});

/** One page of the wallet's pot rows, newest first, and the cursor of the page before it. */
/**
 * An answer's net result: what reached the wallet less its own money, never the event's `net` (the program counts a
 * voucher's principal as the baker's own in it today, which is not its money). `null` until the entry is settled.
 */
const ownNet = (e: EntryRow): string | null =>
  e.settled === 1
    ? (
        BigInt(e.paid ?? "0") +
        BigInt(e.turbo_paid ?? "0") -
        (BigInt(e.amount) - BigInt(e.voucher) + BigInt(e.turbo))
      ).toString()
    : null;

export function walletPotsPage(store: Store, wallet: string, page: WalletPage) {
  if (!hasPots(store.db)) return { items: [] as PotWalletRow[], next_before: null };
  const entries = store.db.query("SELECT * FROM pot_entries WHERE baker = ?").all(wallet) as EntryRow[];
  const groups = new Map<string, EntryRow[]>();
  for (const e of entries)
    (groups.get(`${e.pot}#${e.opening}`) ?? groups.set(`${e.pot}#${e.opening}`, []).get(`${e.pot}#${e.opening}`)!).push(
      e,
    );
  const firstOfGroup = (g: EntryRow[]) => g.map(firstOf).sort(compare)[0]!;
  const older = [...groups.values()]
    .map((g) => ({ g, first: firstOfGroup(g) }))
    .filter((x) => page.before === null || compare(x.first, page.before) < 0)
    .sort((a, b) => compare(b.first, a.first));
  const kept = older.slice(0, page.limit);
  const items = kept.map(({ g, first }): PotWalletRow => {
    const pot = potRowOf(store, g[0]!.pot, g[0]!.opening);
    const ordered = [...g].sort((a, b) => a.answer - b.answer);
    const sum = (pick: (e: EntryRow) => string | null) => ordered.reduce((n, e) => n + BigInt(pick(e) ?? "0"), 0n);
    const putIn = sum((e) => (BigInt(e.amount) - BigInt(e.voucher) + BigInt(e.turbo)).toString());
    const received = sum((e) => (BigInt(e.paid ?? "0") + BigInt(e.turbo_paid ?? "0")).toString());
    const settled = ordered.every((e) => e.settled === 1);
    const s = summaryOf(pot);
    return {
      ...{ pot: s.pot, opening: s.opening, phase: s.phase, cancelled: s.cancelled, settle_mode: s.settle_mode },
      ...{ void_reason: s.void_reason, winners: s.winners, house_demo: s.house_demo, currency: s.currency },
      answers: ordered.map((e) => ({
        ...{ answer: e.answer, amount: e.amount, turbo: e.turbo, joins: e.joins },
        ...{ paid: e.paid, turbo_paid: e.turbo_paid, net: ownNet(e) },
      })),
      ...{
        put_in: putIn.toString(),
        received: received.toString(),
        net: settled ? (received - putIn).toString() : null,
      },
      ...{ settled, first_slot: String(first.slot), last_slot: String(Math.max(...ordered.map((e) => e.last_slot))) },
      names: s.names,
    };
  });
  return { items, next_before: older.length > page.limit ? cursorText(kept[kept.length - 1]!.first) : null };
}

const KEY = /^([1-9A-HJ-NP-Za-km-z]{64,88})\.(\d{1,3})\.(\d{1,3})$/;

/** `GET /api/v1/pot-wins/:key`; a 404 unless the settlement is a win of a closed pot that is no demonstration. */
export function potWinAnswer(store: Store, key: string): PotWin {
  const m = KEY.exec(key);
  if (!m) throw new Refusal(400, "bad_parameter", "A win is named <signature>.<instruction>.<inner instruction>");
  const notFound = () => new Refusal(404, "not_found", "No shared win at this key");
  if (!hasPots(store.db)) throw notFound();
  const settled = store.db
    .query(
      `SELECT slot, block_time, json_extract(data, '$.pot') AS pot, json_extract(data, '$.baker') AS baker,
         json_extract(data, '$.answer') AS answer FROM events
       WHERE signature = ? AND ix_index = ? AND inner_index = ? AND name = 'PotEntrySettled'`,
    )
    .get(m[1]!, Number(m[2]), Number(m[3])) as {
    slot: number;
    block_time: number | null;
    pot: string;
    baker: string;
    answer: number;
  } | null;
  if (settled === null) throw notFound();
  const opened = store.db
    .query("SELECT * FROM pots WHERE pot = ? AND opened_slot <= ? ORDER BY opening DESC LIMIT 1")
    .get(settled.pot, settled.slot) as PotRow | null;
  if (opened === null || opened.phase !== "closed" || opened.house_demo !== 0) throw notFound();
  const mine = store.db
    .query("SELECT * FROM pot_entries WHERE pot = ? AND opening = ? AND baker = ?")
    .all(opened.pot, opened.opening, settled.baker) as EntryRow[];
  const big = (pick: (e: EntryRow) => string | null) => mine.reduce((n, e) => n + BigInt(pick(e) ?? "0"), 0n);
  const put = { amount: big((e) => e.amount), turbo: big((e) => e.turbo), voucher: big((e) => e.voucher) };
  const back = { amount: big((e) => e.paid), turbo: big((e) => e.turbo_paid) };
  if (put.amount + put.turbo === 0n || back.amount + back.turbo <= put.amount + put.turbo) throw notFound();
  return {
    ...freshness(store),
    ...{ key, answer: settled.answer },
    put: { amount: String(put.amount), turbo: String(put.turbo), voucher: String(put.voucher) },
    back: { amount: String(back.amount), turbo: String(back.turbo) },
    settled_at: settled.block_time === null ? null : String(settled.block_time),
    pot: summaryOf(opened),
  };
}
