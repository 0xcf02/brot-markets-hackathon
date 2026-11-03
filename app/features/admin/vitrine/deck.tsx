/**
 * Purpose: who reads what: the investor deck slide by slide, with how many leads reached each and the slide after
 *          which the most people left (marked in words), and the profiles leads gave on /welcome, as plain bars. The
 *          category and text tables sit here too, so the "why" of the best tiles is one look away, with a "People"
 *          column beside open and click: the share whose browser ran /welcome, since link scanners click too.
 * Version: 0.2.0 (2026-11-03: the People column)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import { pct, whole } from "./copy";
import type { Overview, Rate } from "./schemas";

function Bar({ label, value, top, mark }: { label: string; value: number; top: number; mark?: string }) {
  return (
    <li className="grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-2 text-xs">
      <span className="truncate text-muted" title={label}>
        {label}
      </span>
      <span className="h-2 overflow-hidden rounded-full bg-track">
        <span
          className={cx("block h-full", mark ? "bg-error" : "bg-accent")}
          style={{ width: `${(value / Math.max(top, 1)) * 100}%` }}
        />
      </span>
      <span className="tabular-nums">
        {whole(value)}
        {mark ? <span className="ml-1 font-semibold text-error">{mark}</span> : null}
      </span>
    </li>
  );
}

function Rates({ title, rows }: { title: string; rows: Rate[] }) {
  return (
    <table className="w-full text-xs">
      <caption className="pb-1 text-left text-dim">{title}</caption>
      <thead>
        <tr className="text-left text-dim">
          <th className="font-medium">Key</th>
          <th className="font-medium">Sent</th>
          <th className="font-medium">Open</th>
          <th className="font-medium">Click</th>
          <th className="font-medium" title="their browser ran /welcome">
            People
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-t border-line">
            <td className="py-1">{r.key}</td>
            <td>{whole(r.sent)}</td>
            <td>{pct(r.openRate)}</td>
            <td>{pct(r.clickRate)}</td>
            <td>{pct(r.peopleRate)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Deck({ o }: { o: Overview }) {
  const slides = o.deck.slides;
  const topSlide = Math.max(...slides.map((s) => s.leads), 1);
  const topProfile = Math.max(...o.profiles.map((p) => p.people), 1);
  return (
    <Card as="section" aria-labelledby="vitrine-deck" className="space-y-5 p-5" data-testid="vitrine-deck">
      <h2 id="vitrine-deck" className="panel-head">
        Who reads what
      </h2>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-2">
          <p className="m-0 text-xs text-dim">The investor deck, leads per slide</p>
          {slides.length ? (
            <ol className="m-0 list-none space-y-1.5 p-0">
              {slides.map((s) => (
                <Bar
                  key={s.index}
                  label={`${s.index + 1}. ${s.label || "Slide"}`}
                  value={s.leads}
                  top={topSlide}
                  mark={s.index === o.deck.dropAfter ? "most leave after this" : undefined}
                />
              ))}
            </ol>
          ) : (
            <p className="m-0 text-sm text-muted">No one has opened the deck yet.</p>
          )}
        </div>
        <div className="space-y-2">
          <p className="m-0 text-xs text-dim">Profiles given on /welcome</p>
          {o.profiles.length ? (
            <ul className="m-0 list-none space-y-1.5 p-0">
              {o.profiles.map((p) => (
                <Bar key={p.profile} label={p.profile} value={p.people} top={topProfile} />
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted">No profile given yet.</p>
          )}
        </div>
        <Rates title="By category" rows={o.rates.categories} />
        <Rates title="By text" rows={o.rates.variants} />
      </div>
    </Card>
  );
}
