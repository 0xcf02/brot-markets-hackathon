/**
 * Purpose: the creation box at /open (Sprint 19; spec 3.12 of Sprint -1, prototype-lab/campaigns/js/screens/open*.js):
 *          any wallet opens an On-Chain Campaign inside the rules. 1 What and 2 Details build the sentence from typed
 *          slots; 3 Preview, sticky beside them on a wide screen, shows what the transaction carries; 4 Cost prices it at
 *          Pyth's SOL/USD; on a phone a sticky bar keeps the total and the button. The program decides: the box mirrors
 *          its refusals (A-10), shows the deterministic summary of the very bytes (A-3), and never opens twice (T17).
 *          A prefilled box says so and never signs by itself. Only the verdict of the draft on screen opens the review,
 *          and the box is inert while the opening is prepared. A curve the slot accepted is named by its token's ticker.
 *          A stale SOL/USD price is said with its age; a credit's opening keeps the button on screen (2026-11-05) and,
 *          once it opened, goes to the campaign's page. Since Sprint 43 the accepted curve's token shows under its slot
 *          as soon as it is read (answer 5), and since 0.2.9 a burn's mint too, by its ticker from the live list.
 * Version: 0.2.9 (a burn's token named; 0.2.8, "up or down" rounds the price now towards YES; 0.2.7, a search's
 *          minutes or hours fill the deadline; 0.2.6, Sprint 43: the pool average; 0.2.5, the token under the slot;
 *          0.2.4, a credit opening goes to its page; 0.2.3, the price's wait and the credit's button)
 * Sprint:  19 (site: open a campaign); the sixth kind's site; 37b; outside the roadmap, 2026-11-05; 43
 */
"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";

import { Notice } from "@/components/ui/notice";
import { useInstalledWallet } from "@/features/wallet/use-installed-wallet";
import { KIND_NAME } from "../campaign-page/copy";
import { useCurveTokens } from "../campaigns/curve-names";
import { issuesAt, readyToReview } from "./check";
import { BOX, KIND_WORDS } from "./copy";
import { CostSection } from "./cost-section";
import { DetailsSection } from "./details-section";
import { accountOf } from "./draft";
import { feedSources } from "./feed-sources";
import { templateOf } from "./kinds";
import type { KnownName } from "./names";
import { OpenAction } from "./open-action";
import { OpenSheet } from "./open-sheet";
import type { Prefilled } from "./prefill";
import { partsOf, previewFacts } from "./preview";
import { feedOptions, priceReading, slotReadOf } from "./preview-parts";
import { priceInput } from "./target-parse";
import { useTokenSlots } from "./burn-slot";
import { PreviewSection } from "./preview-section";
import type { Suggestion } from "./search";
import { useOpenBox } from "./use-open-box";
import { useOpenFlow } from "./use-open-flow";
import { WhatSection } from "./what-section";
import { CreditOpen, goToCreditOpen } from "./credit-open";
import { issueText, solUsdWait } from "./price-wait";
import { ISSUES_V5 } from "./copy-v5";
import { DuplicateNotice } from "./duplicate-notice";
import { CosignPanel } from "../co-creator/cosign-panel";
import { isFeedKind } from "../campaign-page/proof";

type NowDraft = { kind: string; feedHex: string | null; direction: string };
/** The feed's price now as the target field takes it ("up or down"), rounded so an unchanged price is YES. */
function nowInput(world: Parameters<typeof priceReading>[0], d: NowDraft) {
  const reading = d.kind === "close" ? priceReading(world, d.feedHex) : null;
  return reading ? priceInput(reading.price, reading.exponent, d.direction === "below" ? "up" : "down") : null;
}

export function OpenBox({ prefill, names }: { prefill: Prefilled; names: KnownName[] }) {
  const box = useOpenBox(prefill.draft);
  const { draft, setDraft, world, check, wallet, store } = box;
  const installed = useInstalledWallet();
  const router = useRouter();
  const flow = useOpenFlow({ wallet, store, draw: box.pageIdNow, redraw: box.redraw, onLanded: box.refresh });
  // The search reads the feeds' prices now, so it suggests only campaigns the program would open.
  const sources = useMemo(() => ({ feeds: feedSources(world), names }), [world, names]);
  const feeds = useMemo(() => feedOptions(world), [world]);
  const slot = slotReadOf(draft, box.accounts, box.accountsRead, world?.clock.epoch ?? null, world);
  // A curve the slot accepted is named by its token's ticker (curve-names.tsx); nothing is read for a refused one.
  const pool = draft.kind === "curve" && slot.status === "read" && slot.state.state === "ok" ? accountOf(draft) : null;
  const curves = useCurveTokens(pool ? [pool] : []);
  // Sprint 43: a pool-average campaign's pool, its unit (read even when the pool is refused) and its token; a burn's.
  const { average, burn, named } = useTokenSlots(draft, slot, box.accounts, world);
  const inputs = { draft, check, world, slot, names, wallet, curveName: pool ? curves.nameOf(pool) : null, ...named };
  const facts = previewFacts(inputs);
  const t = templateOf(draft.kind);
  const preparing = flow.flow.step === "preparing";
  // A stale SOL/USD price stops every opening, a credit's too: the box says its age and the program's limit.
  const wait = solUsdWait(world);
  const first = check?.issues[0];
  // Only the verdict of the draft on screen opens the review (H1); the box is inert until it is prepared.
  const review = () => {
    if (check && readyToReview(check, draft) && check.choice && world)
      void flow.review(check.choice, world.clock.unixTimestamp);
  };
  const onPick = (s: Suggestion) =>
    setDraft((d) => ({
      ...d,
      kind: s.kind,
      feedHex: isFeedKind(s.kind) ? (s.feedHex ?? d.feedHex) : d.feedHex,
      account: isFeedKind(s.kind) ? "" : (s.account ?? (s.kind === d.kind ? d.account : "")),
      target: s.target ?? "",
      direction: s.direction ?? d.direction,
      deadline: s.days ? { days: s.days } : s.secs ? { secs: s.secs } : d.deadline,
    }));
  const creditOpen = (
    <CreditOpen
      check={check}
      draft={draft}
      accounts={box.accounts}
      gridSecs={world?.config?.schedule.questionDeadlineGridSecs ?? null}
      onSent={() => (wallet ? box.redraw(wallet) : undefined, box.refresh())}
      onOpened={(id) => router.push(`/c/${id}`)}
      reason={first ? issueText(first, wait) : null}
    />
  );
  // Sprint 37b, path B: a draft naming a co-creator is signed first here and then by the co-creator, from a link.
  // A credit's opening keeps the total, the reasons and the button here and in the phone's bar (2026-11-05): the
  // button leads to the credit's own one in Cost.
  const action = (bar: boolean) =>
    draft.coCreator !== null && !draft.credit ? (
      bar ? null : (
        <CosignPanel check={check} ready={check !== null && readyToReview(check, draft)} config={world?.config ?? null} />
      )
    ) : (
      <OpenAction
        check={check}
        draft={draft}
        connected={wallet !== null}
        wallet={installed}
        preparing={preparing}
        onReview={draft.credit ? goToCreditOpen : review}
        bar={bar}
        credit={draft.credit}
      />
    );
  // A repeated question is said once, by the notice that links its campaign (duplicate-notice.tsx).
  const boxIssues = (check ? issuesAt(check, "box") : []).filter(
    (i) => !(box.duplicate && i.tag === ISSUES_V5.duplicate[1]),
  );
  return (
    <div className="space-y-4 pb-24 min-[861px]:pb-0" data-testid="open-box">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{BOX.kicker}</p>
        <h1 className="font-display text-4xl font-bold">{BOX.title}</h1>
        <p className="max-w-3xl text-sm text-dim">{BOX.lede}</p>
      </header>
      {prefill.fromLink ? <Notice tone="info">{BOX.fromLink}</Notice> : null}
      {box.duplicate ? <DuplicateNotice duplicate={box.duplicate} /> : null}
      {boxIssues.map((issue) => (
        <Notice key={issue.tag} tone={issue.level === "refuse" || issue.level === "block" ? "warn" : "info"}>
          <span data-refusal={issue.refusal}>{issueText(issue, wait)}</span>
        </Notice>
      ))}
      <div
        inert={preparing}
        className="grid grid-cols-1 items-start gap-4 [grid-template-areas:'what'_'details'_'preview'_'cost'] min-[861px]:grid-cols-[minmax(0,1.2fr)_minmax(340px,1fr)] min-[861px]:[grid-template-areas:'what_preview'_'details_preview'_'cost_preview']"
      >
        <WhatSection
          kind={draft.kind}
          sources={sources}
          issues={check ? issuesAt(check, "kind") : []}
          onPick={onPick}
          onKind={(kind) => setDraft((d) => ({ ...d, kind, account: "", target: "", epoch: "" }))}
          kindsEnabled={world?.config?.switches.kindsEnabled ?? null}
        />
        <DetailsSection
          draft={draft}
          setDraft={setDraft}
          check={check}
          parts={partsOf(inputs)}
          feeds={feeds}
          slotRead={slot}
          names={names}
          valueNow={facts.now.value}
          chainNow={world?.clock.unixTimestamp ?? null}
          epochNow={world?.clock.epoch ?? null}
          entriesClose={facts.entriesClose}
          onCheckAgain={box.refresh}
          token={pool ? curves.tokenOf(pool) : (average.token ?? burn.token)}
          pool={average.slot}
          priceNowInput={nowInput(world, draft)}
        />
        <PreviewSection facts={facts} footer={action(false)} />
        <CostSection
          draft={draft}
          setDraft={setDraft}
          check={check}
          world={world}
          wallet={wallet}
          balance={box.balance}
          credits={box.credits}
          action={creditOpen}
        />
      </div>
      {action(true)}
      <OpenSheet
        flow={flow.flow}
        review={{ names, persists: store.persists }}
        context={{ owner: t.owner, kind: KIND_NAME[draft.kind], phrase: KIND_WORDS[draft.kind].phrase }}
        onSign={() => void flow.sign()}
        onAgain={() => (flow.reset(), review())}
        onAnyway={() => flow.flow.step === "recent" && void flow.prepare(flow.flow.choice)}
        onCheck={() => flow.flow.step === "failed" && flow.flow.resume && void flow.resume(flow.flow.resume)}
        onClose={flow.reset}
      />
    </div>
  );
}
