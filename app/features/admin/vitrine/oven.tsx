/**
 * Purpose: the oven, the sending machine's state: on or off (with who-knows-why in the reason), today's sends against
 *          today's cap as brot_claim_batch reads it, when the next batch can go (the scheduler's ten minutes), the
 *          queue (who is due now, and who is past their date with no approved text for their touch, so a dry pipe
 *          shows as dry and not as calm: on 2026-11-03 it ran empty for four hours while the page looked fine), the
 *          bounce guard's last-24-hours rates against the lines where it pauses itself, and the last fourteen days of
 *          sends as bars. The switches (pause, resume, today's cap) are in oven-controls.tsx.
 * Version: 0.2.0 (2026-11-03: the queue)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { Card } from "@/components/ui/card";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Chip } from "../discord/chip";
import { pct, QUEUE, whole } from "./copy";
import { OvenControls } from "./oven-controls";
import type { Overview } from "./schemas";
import { When } from "./when";

function Days({ days, cap }: { days: Overview["days"]; cap: number }) {
  const top = Math.max(cap, ...days.map((d) => d.sent), 1);
  return (
    <figure className="m-0 space-y-1" data-testid="vitrine-days">
      <figcaption className="text-xs text-dim">
        Sends per day, last {days.length} days (the line is today&apos;s cap)
      </figcaption>
      <div className="relative flex h-24 items-end gap-1 border-b border-line">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 border-t border-dashed border-accent"
          style={{ bottom: `${(cap / top) * 100}%` }}
        />
        {days.map((d) => (
          <div
            key={d.day}
            className="flex h-full min-w-0 flex-1 flex-col justify-end"
            title={`${d.day}: ${whole(d.sent)}`}
          >
            <div className="rounded-t-sm bg-accent" style={{ height: `${(d.sent / top) * 100}%` }} />
          </div>
        ))}
      </div>
      <p className="m-0 flex justify-between text-[11px] text-dim">
        <span>{days[0]?.day.slice(5) ?? ""}</span>
        <span>{days.at(-1)?.day.slice(5) ?? ""}</span>
      </p>
    </figure>
  );
}

function GuardLine({
  label,
  rate,
  line,
  sample,
  min,
}: {
  label: string;
  rate: number | null;
  line: number;
  sample: number;
  min: number;
}) {
  const near = rate !== null && sample >= min && rate >= line * 0.75;
  return (
    <div className="space-y-1">
      <p className="m-0 flex justify-between text-xs">
        <span className="text-muted">{label}</span>
        <span className={near ? "font-semibold text-error" : "text-text"}>
          {pct(rate)} <span className="text-dim">/ stops at {pct(line, 0)}</span>
        </span>
      </p>
      <ProgressBar value={rate ?? 0} max={line} label={`${label} against the guard's line`} thin />
    </div>
  );
}

export function Oven({ oven, days }: { oven: Overview["oven"]; days: Overview["days"] }) {
  const g = oven.guard;
  return (
    <Card as="section" aria-labelledby="vitrine-oven" className="space-y-4 p-5" data-testid="vitrine-oven">
      <h2 id="vitrine-oven" className="panel-head">
        The oven
        <span className="ml-1">{oven.paused ? <Chip tone="danger">Off</Chip> : <Chip tone="paid">Baking</Chip>}</span>
      </h2>
      {oven.paused ? (
        <p className="m-0 text-sm">
          Off since <When iso={oven.pausedAt} />
          {oven.reason ? `: ${oven.reason}` : "."}
        </p>
      ) : null}
      <div className="space-y-1">
        <p className="m-0 flex items-baseline justify-between">
          <span className="font-display text-3xl font-bold">{whole(oven.sentToday)}</span>
          <span className="text-sm text-muted">
            of {whole(oven.capToday)} today{oven.capSetToday ? " (set by hand)" : ""}
          </span>
        </p>
        <ProgressBar
          value={oven.sentToday}
          max={Math.max(oven.capToday, 1)}
          label="Today's sends against today's cap"
        />
      </div>
      <dl className="m-0 grid grid-cols-2 gap-3 text-xs">
        <div>
          <dt className="text-dim">Last batch</dt>
          <dd className="m-0">
            <When iso={oven.lastBatchAt} />
          </dd>
        </div>
        <div>
          <dt className="text-dim">Next batch</dt>
          <dd className="m-0">{oven.paused ? "when it is resumed" : <When iso={oven.nextBatchAt} />}</dd>
        </div>
        <div data-testid="oven-due">
          <dt className="text-dim">{QUEUE.due}</dt>
          <dd className="m-0">{oven.due === null ? QUEUE.unknown : whole(oven.due)}</dd>
        </div>
        <div data-testid="oven-blocked">
          <dt className="text-dim">{QUEUE.blocked}</dt>
          <dd className="m-0">
            {oven.blocked === null
              ? QUEUE.unknown
              : oven.blocked.length === 0
                ? QUEUE.none
                : oven.blocked.map((b) => `${whole(b.leads)} at touch ${b.touch}`).join(" · ")}
          </dd>
        </div>
      </dl>
      <div className="space-y-2">
        <p className="m-0 text-xs text-dim">
          The guard, last 24 h ({whole(g.sample)} sends; it judges from {whole(g.minSample)})
        </p>
        <GuardLine label="Bounces" rate={g.bounceRate} line={g.maxBounce} sample={g.sample} min={g.minSample} />
        <GuardLine label="Deferred" rate={g.deferredRate} line={g.maxDeferred} sample={g.sample} min={g.minSample} />
      </div>
      <Days days={days} cap={oven.capToday} />
      <OvenControls paused={oven.paused} cap={oven.capToday} />
    </Card>
  );
}
