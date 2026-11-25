/**
 * Purpose: one shared win as a read route (`/api/v1/wins/:key`; 2026-11-16, the founder: the X post carries the
 *          campaign's link and the win's picture shows by itself). The key is the settlement a baker shares, as the
 *          program's event names it (`<signature>.<instruction>.<inner instruction>`, since one transaction can settle
 *          several entries): its `EntrySettled` to a baker, that entry's joins in the same opening (by side, the Turbo
 *          on top, the voucher's part), and the closed campaign, so the site draws the card on the server from the
 *          chain's record and never from numbers a link claims. Only a win answers (more back than in, the Victory
 *          Screen's rule, features/victory/model.ts); anything else is a 404, as is a campaign not closed yet. The
 *          answer never names the wallet; the settlement it is asked about is public on the chain. Since Sprint 47, a
 *          settlement of a house demonstration (QUESTION-FORMATS-SPEC 1.0.3 section 7.9, "no My wins") is a 404 too.
 *          Since Sprint 48 its `campaign`, a closed-campaigns item (closed.ts), carries `house_demo` too: `false`, or
 *          `null` when the indexer cannot tell (no `CakeCreated` found), since a known demonstration's settlement is a
 *          404 (Sprint 48's fix rounds, diff audit I1 and lane qw's red team M1). Since Sprint 49 its `campaign` carries
 *          `cake` too, the names of a kind 19 opening's answers (cake-names.ts; `null` on every other kind and when the
 *          indexer cannot tell), so the card names the question without a second request.
 * Version: 0.1.3 (Sprint 49: `campaign.cake`; 0.1.2, Sprint 48: `campaign.house_demo`, named; 0.1.1, Sprint 47)
 * Sprint:  outside the roadmap (the Victory Screen's link preview, 2026-11-16); 47 (lane qs); 48; 49
 */
import { isHouseDemoOpening } from "../cakes";
import type { Store } from "../db/store";
import type { Unreadable } from "./cake-names";
import { closedPage } from "./closed";
import { freshness } from "./queries";
import { Refusal } from "./refusal";

const KEY = /^([1-9A-HJ-NP-Za-km-z]{64,88})\.(\d{1,3})\.(\d{1,3})$/;

type Settlement = {
  campaign: string;
  opening: number;
  recipient: string;
  paid: string;
  turbo_amount: string;
  block_time: number | null;
};
type Join = { side: string; amount: string; turbo_amount: string; voucher: string | null };

/** A key the route reads, or a 400: the signature, the instruction and the inner instruction of the settlement. */
export function winKeyOf(text: string): { signature: string; ix: number; inner: number } {
  const m = KEY.exec(text);
  if (!m) throw new Refusal(400, "bad_parameter", "A win is named <signature>.<instruction>.<inner instruction>");
  return { signature: m[1]!, ix: Number(m[2]), inner: Number(m[3]) };
}

const notFound = () => new Refusal(404, "not_found", "No shared win at this key");

export function sharedWinAnswer(store: Store, text: string, onUnreadable?: (u: Unreadable) => void) {
  const key = winKeyOf(text);
  const settled = store.db
    .query(
      `SELECT campaign, opening, recipient, paid, turbo_amount, block_time FROM settlements
       WHERE signature = ? AND ix_index = ? AND inner_index = ? AND role = 'baker'`,
    )
    .get(key.signature, key.ix, key.inner) as Settlement | null;
  // Sprint 47 (section 7.9: no "My wins" on a house demonstration): never a shared win either.
  if (!settled || isHouseDemoOpening(store, settled.campaign, settled.opening)) throw notFound();
  const joins = store.db
    .query(`SELECT side, amount, turbo_amount, voucher FROM entries WHERE campaign = ? AND opening = ? AND baker = ?`)
    .all(settled.campaign, settled.opening, settled.recipient) as Join[];
  const put = { yes: 0n, no: 0n, turbo: 0n, voucher: 0n };
  for (const j of joins) {
    if (j.side === "Yes") put.yes += BigInt(j.amount);
    else put.no += BigInt(j.amount);
    put.turbo += BigInt(j.turbo_amount);
    if (j.voucher !== null) put.voucher += BigInt(j.amount);
  }
  const back = { amount: BigInt(settled.paid), turbo: BigInt(settled.turbo_amount) };
  const entered = put.yes + put.no + put.turbo;
  if (entered === 0n || back.amount + back.turbo <= entered) throw notFound();
  const [campaign] = closedPage(
    store,
    { ...{ campaign: settled.campaign, opening: settled.opening }, ...{ limit: 1, offset: 0 } },
    onUnreadable,
  ).items;
  if (!campaign) throw notFound();
  return {
    ...freshness(store),
    key: text,
    put: { yes: String(put.yes), no: String(put.no), turbo: String(put.turbo), voucher: String(put.voucher) },
    back: { amount: String(back.amount), turbo: String(back.turbo) },
    settled_at: settled.block_time === null ? null : String(settled.block_time),
    campaign,
  };
}
