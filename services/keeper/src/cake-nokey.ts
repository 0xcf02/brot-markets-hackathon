/**
 * Purpose: a due price record with no Pyth service key (Sprint 53, lane qs; Sprint 52's delta L4): the keeper cannot try it, and the
 *          question will void as a technical failure (everything back) when its window ends, so a person hears of it at the SAME marks the
 *          price records' failed tries give (cake-moments.ts): `cake_grace_ending` `early` as soon as a record is due and cannot be
 *          tried, and `ending` in the last eighth of its grace, each once per record, naming the cause (`why`), beside the one
 *          `cake_feed_unfetchable` the duty already says. No read, no network.
 * Version: 0.1.0
 * Sprint:  53 (lane qs)
 */
import type { CakeTask } from "./cake-duty";
import type { Missing } from "./cake-rules";

/** The marks for `due` records of `t`'s Cake at chain time `now`. */
export function noKeyMarks(t: CakeTask, due: readonly Missing[], now: bigint) {
  for (const m of due) {
    if (m.lastAt === undefined) continue;
    const base = `${t.cakeAt}:${m.subject}:${m.what}`;
    const detail = { campaign: t.campaign, subject: m.subject, what: m.what, tries: 0, lastAt: Number(m.lastAt) };
    t.alert("cake_grace_ending", `${base}:early`, { ...detail, stage: "early", why: "no Pyth service key" });
    if (m.lastAt - now < BigInt(t.cake.priceGraceSecs) / 8n)
      t.alert("cake_grace_ending", `${base}:ending`, { ...detail, stage: "ending", why: "no Pyth service key" });
  }
}
