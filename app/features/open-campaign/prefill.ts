/**
 * Purpose: the creation box's prefill (proposal §3.8; TP §3.6 "Links"): `/open` accepts a template id and slot values
 *          in the URL — `t` (or `template`), `kind`, `feed` (a symbol such as BTC/USD, or the feed id in hex), `dir`,
 *          `target`, `days` (whole days from 1, LINK_DAYS) or `deadline` (Unix seconds), `epoch` and `account`, each
 *          checked against its field's own form, anything else dropped. The amount is never read from a link: it stays the first tier's
 *          price until the creator picks another. A prefilled box is labelled as such and never signs anything: a link only fills the
 *          draft, and "Review and sign" waits for the creator's click. A graduation campaign takes no target from a link:
 *          its target is its curve's threshold, read from the chain.
 * Version: 0.3.2 (Sprint 34's review: v5's durations, no 3-to-90-day bounds; 0.3.1, Sprint 34: the tier's price;
 *          0.3.0, the sixth kind; 0.2.0, Sprint 19's review, M6: no amount)
 * Sprint:  19 (site: open a campaign); the sixth kind's site; 34
 */
import { isAddress } from "@solana/kit";
import { feedsOf } from "@brot/sdk/read";

import type { KindName } from "../campaign-page/proof";
import { EMPTY_DRAFT, type Draft } from "./draft";
import { templateById } from "./kinds";
import { FEED_CLUSTER } from "./reads";
import { isFeedKind } from "../campaign-page/proof";

export type Query = Record<string, string | string[] | undefined>;
export type Prefilled = { draft: Draft; fromLink: boolean };

/** The parameters a link may carry; any one of them present makes the box say it came from a link. */
export const PREFILL_KEYS = ["t", "template", "kind", "feed", "dir", "target", "days", "deadline", "epoch", "account"];

/**
 * The days a link or a search may name: from 1 (above v5's 15-minute floor; a config with a longer minimum is refused by
 * the box's own rule, check-v5.ts) and, with no maximum in v5 unless `max_duration_secs` is set (which the program then
 * checks), a bound on the input only, never a rule of the program.
 */
export const LINK_DAYS = { min: 1, max: 9_999 } as const;
export const linkDays = (n: number) => Math.min(LINK_DAYS.max, Math.max(LINK_DAYS.min, n));

const KINDS: readonly KindName[] = ["price", "burn", "lock", "pool", "stake", "curve", "average", "close"];
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim();

/** A listed feed by its symbol ("BTC/USD", "btc") or its hex id, or `null`. */
export function feedFromLink(text: string | undefined): string | null {
  if (!text) return null;
  const wanted = text.toLowerCase().replace(/^0x/, "");
  const found = feedsOf(FEED_CLUSTER).find(([hex, symbol]) => {
    const name = symbol.replace(/^Crypto\./, "").toLowerCase();
    return hex === wanted || name === wanted || name.split("/")[0] === wanted;
  });
  return found ? found[0] : null;
}

export function prefillOf(query: Query): Prefilled {
  const fromLink = PREFILL_KEYS.some((key) => one(query[key]) !== undefined && one(query[key]) !== "");
  const template = templateById(one(query.t) ?? one(query.template));
  const kindParam = one(query.kind) as KindName | undefined;
  const kind = template?.kind ?? (kindParam && KINDS.includes(kindParam) ? kindParam : EMPTY_DRAFT.kind);
  const draft: Draft = { ...EMPTY_DRAFT, kind };
  if (isFeedKind(kind)) draft.feedHex = feedFromLink(one(query.feed));
  const dir = one(query.dir);
  if (dir === "above" || dir === "below") draft.direction = dir;
  const target = one(query.target);
  if (kind !== "curve" && target && /^[\d.,_]{1,48}$/.test(target)) draft.target = target;
  const days = one(query.days);
  const deadline = one(query.deadline);
  if (days && /^\d{1,4}$/.test(days) && Number(days) >= LINK_DAYS.min && Number(days) <= LINK_DAYS.max)
    draft.deadline = { days: Number(days) };
  else if (deadline && /^\d{9,12}$/.test(deadline)) draft.deadline = { at: BigInt(deadline) };
  const epoch = one(query.epoch);
  if (epoch && /^\d{1,19}$/.test(epoch)) draft.epoch = epoch;
  const account = one(query.account);
  if (!isFeedKind(kind) && account && isAddress(account)) draft.account = account;
  // The amount is never taken from a link: the creator picks what they pay (the adversarial review, M6).
  return { draft, fromLink };
}
