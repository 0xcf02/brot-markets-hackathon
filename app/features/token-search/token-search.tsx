/**
 * Purpose: the token slot of an opening (Sprint 43 §6 and §7.4): tabs by kind of asset over one box that takes a
 *          ticker, a name, or a pasted mint or pool address, and lists what matches as it is typed (an empty box shows
 *          the tab's list); a pool token picked shows whole (`TokenPicked`) with its pools, a Pyth feed picked shows
 *          as a price campaign (`FeedPicked`). The same combobox as the opening box's own search: arrows, Enter takes
 *          the highlighted asset or the first, Escape closes. The query stays in the browser. Since 0.3.0 the
 *          pool-average opening uses it over the live list (pool-search.tsx): its own tabs and words, and a pick hands
 *          the token's deepest openable pool (or the pasted one) to the box instead of showing it here. Since 0.4.0 the
 *          box's first search (asset-search.tsx) hands a picked feed to its caller as well.
 * Version: 0.4.1 (the help in an "i" for the opening box; 0.4.0, a feed's pick handed over; 0.3.0, the live list's pick; 0.2.0, the tabs and the Pyth feeds)
 * Sprint:  43 (finding a token by its ticker)
 */
"use client";

import { Search } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";

import { InfoTip } from "@/components/ui/info-tip";
import { Tabs } from "@/components/ui/tabs";
import { SEARCH, TABS } from "./copy";
import { FeedPicked } from "./feed-picked";
import type { Asset, Feed, Token } from "./model";
import { findAssets, TAB_IDS, tabCount, type TabId } from "./tabs";
import { TokenList } from "./token-list";
import { TokenPicked } from "./token-picked";

type Picked = { token: Token; pool: string } | { feed: Feed; perp: boolean };

type Words = { label: string; placeholder: string; help: string };

export function TokenSearch({
  tokens,
  feeds,
  now,
  tabIds = TAB_IDS,
  words = SEARCH,
  onPickPool,
  onPickFeed,
  compact = false,
}: {
  tokens: Token[];
  feeds: Feed[];
  now: number;
  tabIds?: readonly TabId[];
  words?: Words;
  /** The opening box's redesign (2026-11-12): the help in the label's "i" instead of a line under the box. */
  compact?: boolean;
  /** The live list: a pick hands the pool to the caller, and the box clears for another search. */
  onPickPool?: (pool: string, token: Token) => void;
  /** The opening box: a feed's pick goes to the caller too. */
  onPickFeed?: (feed: Feed) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<TabId>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState<Picked | null>(null);
  const found = useMemo(() => findAssets(tokens, feeds, tab, query, now), [tokens, feeds, tab, query, now]);
  const tabs = useMemo(() => {
    const assets = [...feeds, ...tokens];
    return tabIds.map((t) => ({ id: t, label: `${TABS[t].label} ${tabCount(assets, t, now)}` }));
  }, [tokens, feeds, now, tabIds]);
  const items = found.hits;

  const pick = (a: Asset) => {
    if ((onPickPool && a.type === "pool") || (onPickFeed && a.type === "feed")) {
      if (a.type === "feed") onPickFeed!(a);
      else onPickPool!(a.pools.some((p) => p.address === found.pool) ? found.pool! : a.pools[0].address, a);
      setQuery("");
      setOpen(false);
      setActive(-1);
      return;
    }
    if (a.type === "feed") setPicked({ feed: a, perp: tab === "perp" });
    // A pasted pool picks that pool; otherwise the token's deepest.
    else
      setPicked({ token: a, pool: a.pools.some((p) => p.address === found.pool) ? found.pool! : a.pools[0].address });
    setOpen(false);
    setActive(-1);
  };
  const back = () => (setPicked(null), setOpen(true));

  if (picked && "feed" in picked) return <FeedPicked feed={picked.feed} perp={picked.perp} onChange={back} />;
  if (picked)
    return (
      <TokenPicked
        token={picked.token}
        pool={picked.pool}
        onPool={(pool) => setPicked({ ...picked, pool })}
        onChange={back}
      />
    );

  return (
    <div className="op-combo relative">
      <Tabs
        items={tabs}
        value={tab}
        label={SEARCH.tabsLabel}
        onChange={(t) => (setTab(t as TabId), setActive(-1), setOpen(true), input.current?.focus())}
      />
      {/* The opening box's redesign (2026-11-12): the help one tap away, in the label's "i". */}
      <span className="mt-2 flex items-center gap-1.5">
        <label htmlFor={`${id}-q`} className="op-label">
          {words.label}
        </label>
        {compact ? <InfoTip label={`About ${words.label.toLowerCase()}`}>{words.help}</InfoTip> : null}
      </span>
      <div className="op-qbox mt-1.5">
        <Search className="size-4" aria-hidden="true" />
        <input
          ref={input}
          id={`${id}-q`}
          className="input"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-describedby={`${id}-help`}
          aria-activedescendant={open && active >= 0 ? `${id}-o${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          value={query}
          placeholder={words.placeholder}
          onChange={(e) => (setQuery(e.target.value), setOpen(true), setActive(-1))}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") return setOpen(false);
            if (!["ArrowDown", "ArrowUp", "Enter"].includes(e.key) || items.length === 0) return;
            e.preventDefault();
            if (e.key === "Enter") return pick(items[active >= 0 ? active : 0]);
            setOpen(true);
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive((i) => (i + step + items.length) % items.length);
          }}
        />
        {open ? (
          <TokenList
            id={id}
            found={found}
            tab={tab}
            now={now}
            active={active}
            onPick={pick}
            onActive={setActive}
            live={onPickPool !== undefined || onPickFeed !== undefined}
          />
        ) : null}
      </div>
      <p id={`${id}-help`} className={compact ? "sr-only" : "help mt-1.5"}>
        {words.help}
      </p>
      <p className="sr-only" aria-live="polite">
        {query ? SEARCH.results(found.hits.length) : ""}
      </p>
    </div>
  );
}
