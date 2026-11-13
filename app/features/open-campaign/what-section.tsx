/**
 * Purpose: section 1 of the creation box, "What" (spec 3.12; TP §3.6). First, since 0.3.0, the token search of the
 *          prototype (token-search/asset-search.tsx): the Pyth prices and the live token list on tabs, a pick filling
 *          the kind and its feed or account and offering the asset's other question. Then the eight kinds as compact
 *          tiles (since 0.4.0, the founder's redesign: the name, "Soon" when closed, what it reads and when it opens in
 *          its "i"). Then the combobox "What should the chain answer?", its help in an "i", over the templates, the
 *          pinned Pyth feeds and the reviewed names, with the keyboard of a listbox (arrows, Enter, Escape) and a polite
 *          count for screen readers; outside the grammar, "we can't check this on-chain" and the nearest templates.
 *          What is typed in either search stays in the browser and is never sent or stored (D-j); a pick fills only
 *          what its search says, checked like a typed field.
 * Version: 0.4.0 (the redesign's tiles; 0.3.0, the token search first, at the founder's word on 2026-11-12; 0.2.0, the
 *          UI overhaul: the prototype's list, each suggestion a whole campaign sentence; 0.1.1, the Sprint 19 reviews)
 * Sprint:  19 (site: open a campaign); 43 (finding a token by its ticker); outside the roadmap, 2026-11-12
 */
"use client";

import { useId, useMemo, useState } from "react";
import { Search } from "lucide-react";

import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import { InfoTip } from "@/components/ui/info-tip";
import { KindTile } from "@/components/ui/kind-tile";
import { KIND_NAME } from "../campaign-page/copy";
import type { KindName } from "../campaign-page/proof";
import type { Issue } from "./check";
import { BOX, WHAT } from "./copy";
import { SHORT } from "./copy-short";
import { IssueList } from "./issue-list";
import { opensIn, opensText, TEMPLATES } from "./kinds";
import { search, type SearchSources, type Suggestion } from "./search";
import { WhatList } from "./what-list";
import { AssetSearch } from "../token-search/asset-search";
import { isFeedKind } from "../campaign-page/proof";

export function WhatSection({
  kind,
  sources,
  issues,
  onPick,
  onKind,
  kindsEnabled,
}: {
  kind: KindName;
  sources: SearchSources;
  /** The config's `kinds_enabled`, `null` until read: which kinds open (Sprint 24). */
  kindsEnabled: number | null;
  issues: readonly Issue[];
  onPick: (s: Suggestion) => void;
  onKind: (kind: KindName) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const result = useMemo(() => search(query, sources), [query, sources]);
  const { items } = result;
  // `clear`: a suggestion of the sentence search closes it; a pick from the asset search leaves it alone.
  const pick = (s: Suggestion, clear = true) => {
    onPick(s);
    if (clear) {
      setQuery("");
      setOpen(false);
      setActive(-1);
    }
    // As in the prototype, the cursor goes on to what is left to type: the account, or else the target.
    const next = !isFeedKind(s.kind) && !s.account ? "account" : "target";
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[data-op-next="${next}"]`)?.focus());
  };
  const expanded = open && items.length > 0;
  return (
    <Card as="section" aria-labelledby={`${id}-h`} className="space-y-3 p-4 [grid-area:what]">
      <h2 id={`${id}-h`} className="op-h">
        <span className="op-n" aria-hidden="true">
          1
        </span>
        {BOX.what}
      </h2>
      <AssetSearch
        feeds={sources.feeds}
        kind={kind}
        onPick={(a) => pick({ kind: a.kind, feedHex: a.feedHex, account: a.account }, false)}
      />
      <fieldset>
        <legend className="mb-1.5 text-xs font-medium text-muted">{WHAT.orPick}</legend>
        {/* The redesign (2026-11-12): a tile is the kind's name; what it reads and when it opens, in its "i". */}
        <div className="op2-kinds">
          {TEMPLATES.map((t) => {
            const now = opensIn(t, kindsEnabled) === "now";
            return (
              <div key={t.kind} className={cx("op2-kind", kind === t.kind && "on", !now && "later")}>
                <label>
                  <input
                    type="radio"
                    name={`${id}-kind`}
                    value={t.kind}
                    checked={kind === t.kind}
                    onChange={() => onKind(t.kind)}
                    className="sr-only"
                  />
                  <KindTile kind={t.kind} small />
                  <b>{KIND_NAME[t.kind]}</b>
                  {now ? null : <em className="op2-soon">{SHORT.soon}</em>}
                </label>
                <InfoTip label={SHORT.about(KIND_NAME[t.kind])}>
                  {WHAT.kindLong[t.kind]}. {opensText(t, kindsEnabled)}.
                </InfoTip>
              </div>
            );
          })}
        </div>
      </fieldset>
      <div className="op-combo relative">
        <span className="flex items-center gap-1.5">
          <label htmlFor={`${id}-q`} className="op-label">
            {WHAT.search}
          </label>
          <InfoTip label={SHORT.about(WHAT.search)}>{WHAT.searchHelp}</InfoTip>
        </span>
        <div className="op-qbox mt-1.5">
          <Search className="size-4" aria-hidden="true" />
          <input
            id={`${id}-q`}
            className="input"
            role="combobox"
            aria-expanded={expanded}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-describedby={`${id}-help`}
            aria-activedescendant={expanded && active >= 0 ? `${id}-o${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            value={query}
            placeholder={WHAT.placeholder}
            onChange={(e) => (setQuery(e.target.value), setOpen(true), setActive(-1))}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") return setOpen(false);
              if (!["ArrowDown", "ArrowUp", "Enter"].includes(e.key) || items.length === 0) return;
              e.preventDefault();
              // Enter takes the highlighted suggestion, or the first, as a search bar does.
              if (e.key === "Enter") return pick(items[active >= 0 ? active : 0]);
              const step = e.key === "ArrowDown" ? 1 : -1;
              setOpen(true);
              setActive((i) => (i + step + items.length) % items.length);
            }}
          />
          {expanded ? (
            <WhatList
              id={id}
              result={result}
              active={active}
              onPick={pick}
              onActive={setActive}
              kindsEnabled={kindsEnabled}
            />
          ) : null}
        </div>
        <p id={`${id}-help`} className="sr-only">
          {WHAT.searchHelp}
        </p>
        <p className="sr-only" aria-live="polite">
          {open && query ? (result.outside ? WHAT.countOutside(items.length) : WHAT.count(items.length)) : ""}
        </p>
      </div>
      <IssueList issues={issues} />
    </Card>
  );
}
