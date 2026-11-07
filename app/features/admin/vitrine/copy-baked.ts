/**
 * Purpose: Baked's one line on top of the Vitrine page, a pure function of the overview in a fixed order of urgency:
 *          the oven off; the guard close to its line; a dry pipe (nothing due while under today's cap: the texts that
 *          hold leads back when there are, else the empty queue; on 2026-11-03 the queue ran dry for four hours while
 *          the page looked calm); investors waiting on a Croissant, then on a call with Bernardo; leads held back by a
 *          missing text while the queue still flows; hot leads; the leakiest step; else today's count. So the same
 *          numbers always say the same thing, and copy.test.ts holds the order. Split from copy.ts on 2026-11-03.
 *          Since 0.4.0 a campaign that is not running speaks first (stopped, draft, paused: copy-campaign.ts), and
 *          the queue's lines speak only for a running one.
 * Version: 0.4.0 (2026-11-07: the campaign's state first; 0.3.0, 2026-11-03: the dry pipe, the texts that hold
 *          leads back, the waiting calls; 0.2.0, 2026-11-03: "Asked" split into Deck and Croissant)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
import { pct, STEP, whole } from "./copy";
import { campaignLine } from "./copy-campaign";
import type { Overview } from "./schemas";

export type Pose = "approve" | "deadpan" | "impatient" | "point" | "skeptical" | "sulking" | "tapping" | "tired";
export type Line = { pose: Pose; text: string };

/** "120 leads are due a touch-2 email that has no approved text." (one touch) or the total with each touch. */
export function blockedLine(blocked: { touch: number; leads: number }[]): string {
  const total = blocked.reduce((n, b) => n + b.leads, 0);
  if (blocked.length === 1) {
    const [b] = blocked;
    return `${whole(b.leads)} lead${b.leads === 1 ? " is" : "s are"} due a touch-${b.touch} email that has no approved text.`;
  }
  const each = blocked.map((b) => `${whole(b.leads)} for touch ${b.touch}`).join(", ");
  return `${whole(total)} leads are due an email that has no approved text (${each}).`;
}

const waitingLine = (n: number, one: string, many: string) =>
  n === 1 ? `One investor ${one}` : `${n} investors ${many}`;

export function bakedSays(o: Overview): Line {
  const { oven, conveyor, counter } = o;
  const campaign = campaignLine(o.campaign);
  if (campaign) return campaign;
  if (oven.paused)
    return {
      pose: "sulking",
      text: `The oven is off${oven.reason ? `: ${oven.reason}` : ""}. Nothing goes out until someone resumes it.`,
    };
  const g = oven.guard;
  if (g.bounceRate !== null && g.sample >= g.minSample && g.bounceRate >= g.maxBounce * 0.75)
    return {
      pose: "impatient",
      text: `Bounces are at ${pct(g.bounceRate)}, close to the ${pct(g.maxBounce, 0)} line where the oven stops itself.`,
    };
  const blocked = oven.blocked ?? [];
  if (oven.due === 0 && oven.sentToday < oven.capToday)
    return blocked.length
      ? { pose: "impatient", text: blockedLine(blocked) }
      : {
          pose: "deadpan",
          text: "The queue is empty: nothing verified is waiting to go out, and today's cap is not reached.",
        };
  const croissant = counter.filter((l) => l.croissant?.status === "requested").length;
  if (croissant > 0)
    return {
      pose: "tapping",
      text: waitingLine(
        croissant,
        "asked for the Croissant and is waiting on us.",
        "asked for the Croissant and are waiting on us.",
      ),
    };
  const calls = counter.filter((l) => l.call !== null).length;
  if (calls > 0)
    return {
      pose: "tapping",
      text: waitingLine(
        calls,
        "proposed a call time and is waiting on Bernardo.",
        "proposed a call time and are waiting on Bernardo.",
      ),
    };
  if (blocked.length) return { pose: "impatient", text: blockedLine(blocked) };
  const hot = counter.filter((l) => l.stage === "hot").length;
  if (hot > 0)
    return { pose: "point", text: `${hot} hot lead${hot === 1 ? "" : "s"} on the counter. Someone call them.` };
  if (conveyor.leakiest)
    return {
      pose: "skeptical",
      text: `Most of the dough falls off at "${STEP[conveyor.leakiest].label}". That is the step to fix.`,
    };
  if (oven.sentToday === 0) return { pose: "tired", text: "Nothing has gone out today yet." };
  return { pose: "approve", text: `${whole(oven.sentToday)} of ${whole(oven.capToday)} out today. Steady.` };
}
