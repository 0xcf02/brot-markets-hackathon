/**
 * Purpose: section 3 of the creation box, "Preview" (spec 3.12; proposal Appendix B), built from the draft as `checkBox`
 *          reads it and the arguments it built (`OpenArgs`): the sentence; the value now with "if resolved now"; the rule,
 *          a line per row with the whole words in its "i" (the account and its explorer link, the deadline in UTC and in
 *          the visitor's time, when entries close, the one-sided and void refunds, no entry, who decides); the money in
 *          three cells with the notices in one line and its "i"; the creator notice on every kind but price (BR-26), with
 *          who else can move the number; and the campaign's card as the list will show it. Sticky beside the builder on
 *          a wide screen; the total and "Review and sign" sit at its foot.
 * Version: 0.3.0 (the founder's /open redesign, 2026-11-12: one line per row, the rest one tap away; 0.2.0, Sprint 19)
 * Sprint:  19 (site: open a campaign); outside the roadmap, 2026-11-12
 */
"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { CircleAlert, ExternalLink } from "lucide-react";

import { InfoTip } from "@/components/ui/info-tip";
import { StateChip } from "@/components/ui/state-chip";
import { cx } from "@/components/ui/cx";
import { formatUtc, shortAddress } from "@/lib/brot";
import { explorerAddress } from "@/lib/config";
import { CampaignCard } from "../campaigns/campaign-card";
import { local } from "../campaign-page/format";
import { PRINCIPLE } from "../how/copy";
import { BOX, PREVIEW } from "./copy";
import { NO_ENTRY_RULE, NO_TAKE_BACK } from "./copy-money";
import { SHORT } from "./copy-short";
import type { PreviewFacts } from "./preview";
import { useIsClient } from "@/lib/use-is-client";

const L = PREVIEW.labels;

const Line = ({ label, children, tip }: { label: string; children: ReactNode; tip?: ReactNode }) => (
  <li className="op2-line">
    <b>{label}</b>
    <span>{children}</span>
    {tip ? <InfoTip label={SHORT.about(label)}>{tip}</InfoTip> : <span />}
  </li>
);

const Cell = ({ label, children, className }: { label: string; children: ReactNode; className?: string }) => (
  <div className="op2-cell">
    <small>{label}</small>
    <b className={className}>{children}</b>
  </div>
);

export function PreviewSection({ facts, footer }: { facts: PreviewFacts; footer: ReactNode }) {
  const n = facts.now;
  const client = useIsClient();
  const c = facts.cells;
  return (
    <section
      aria-labelledby="open-preview-h"
      className="rounded-md border border-line bg-panel [grid-area:preview] min-[861px]:sticky min-[861px]:top-20 min-[861px]:flex min-[861px]:max-h-[calc(100vh-6rem)] min-[861px]:flex-col"
    >
      <div className="space-y-4 p-4 min-[861px]:min-h-0 min-[861px]:flex-1 min-[861px]:overflow-auto">
        <h2 id="open-preview-h" className="op-h">
          <span className="op-n" aria-hidden="true">
            3
          </span>
          {BOX.preview}
          <span className="chip">{BOX.notSigned}</span>
        </h2>
        <p className="font-display text-2xl font-bold leading-tight" data-testid="open-sentence">
          {facts.sentence}
        </p>
        <div className="op2-cells">
          <Cell label={PREVIEW.now(n.name)}>{n.value ?? "–"}</Cell>
          <Cell label={PREVIEW.yesAt(n.below)}>{n.target ?? PREVIEW.noTarget}</Cell>
          <Cell
            label={PREVIEW.ifResolvedNow}
            className={cx(n.ifNow === "YES" && "text-yes", n.ifNow === "NO" && "text-no")}
          >
            {n.ifNow ? (
              <span data-testid="if-now">{n.ifNow}</span>
            ) : facts.epochKind ? (
              <span className="font-normal">{PREVIEW.decidedAtEpoch}</span>
            ) : (
              "–"
            )}
          </Cell>
        </div>
        <div>
          <h3 className="text-sm font-semibold">{PREVIEW.rule}</h3>
          <ul className="mt-1 list-none p-0">
            {facts.account ? (
              <Line label={L.reads}>
                <a
                  href={explorerAddress(facts.account.address)}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono underline"
                  title={facts.account.label}
                >
                  {shortAddress(facts.account.address)}
                  <ExternalLink className="ml-0.5 inline size-3" aria-hidden="true" />
                </a>
              </Line>
            ) : null}
            <Line label={L.rule} tip={facts.rule}>
              {facts.ruleShort}
            </Line>
            {facts.deadlineAt !== null ? (
              <Line label={L.deadline} tip={client ? local(facts.deadlineAt) : undefined}>
                {formatUtc(facts.deadlineAt)}
              </Line>
            ) : null}
            {facts.entriesClose !== null ? (
              <Line label={L.closes} tip={client ? local(facts.entriesClose) : undefined}>
                {formatUtc(facts.entriesClose)}
              </Line>
            ) : null}
            <Line label={L.oneSided} tip={facts.team ? PREVIEW.oneSidedTeam : PREVIEW.oneSided}>
              {SHORT.rule.oneSided}
            </Line>
            <Line label={L.voided} tip={facts.team ? PREVIEW.voidedTeam : PREVIEW.voided}>
              {facts.team ? SHORT.rule.voidedTeam : SHORT.rule.voided}
            </Line>
            {facts.team ? null : (
              <Line label={L.noEntry} tip={NO_ENTRY_RULE}>
                {SHORT.rule.noEntry}
              </Line>
            )}
            <Line
              label={L.who}
              tip={`${PREVIEW.who(PRINCIPLE, facts.team)}${facts.creatorNotice ? ` ${PREVIEW.whoCreator}` : ""}`}
            >
              {SHORT.rule.who}{" "}
              <Link href="/record" className="underline">
                {PREVIEW.whoLink}
              </Link>
            </Line>
          </ul>
        </div>
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold">{PREVIEW.money}</h3>
          <div className="op2-cells">
            <Cell label={SHORT.money.prize}>{c.prize ?? "–"}</Cell>
            <Cell label={SHORT.money.cut}>{SHORT.money.cutValue(c.feePct)}</Cell>
            <Cell label={SHORT.money.share} className="text-accent-soft">
              {SHORT.money.shareValue(c.sharePct)}
            </Cell>
          </div>
          <p className="flex items-center gap-1.5 text-xs text-muted">
            {SHORT.money.line}
            <InfoTip label={SHORT.about(PREVIEW.money)}>
              {facts.money.join(". ")}. {facts.team ? null : NO_TAKE_BACK}
            </InfoTip>
          </p>
        </div>
        {facts.creatorNotice ? (
          <p className="flex gap-2 rounded-sm bg-st-review-bg p-3 text-xs text-st-review-fg" data-notice="creator">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            <span>
              {PREVIEW.creatorNotice}
              {facts.othersCanPush ? ` ${facts.othersCanPush}` : null}
            </span>
          </p>
        ) : null}
        <div>
          <h3 className="mb-1.5 flex flex-wrap items-center gap-2 text-sm font-semibold">
            {SHORT.inList}
            <StateChip state="open" />
            {facts.card && facts.complete ? null : (
              <span className="text-xs font-normal text-muted">· {SHORT.inListWhen}</span>
            )}
          </h3>
          {facts.card && facts.complete ? (
            <div inert className="pointer-events-none">
              <CampaignCard
                card={facts.card}
                now={facts.card.opensAt ?? 0n}
                reading={undefined}
                preview
                saved={false}
                onToggle={() => undefined}
              />
            </div>
          ) : null}
        </div>
      </div>
      {footer}
    </section>
  );
}
