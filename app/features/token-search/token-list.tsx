/**
 * Purpose: the token search's drop-down (Sprint 43 §7.4): what can be opened, a pool token with its icon, ticker, name,
 *          full mint, deepest liquidity and quote (with its 24-hour volume or its age on those tabs) and a warning when
 *          other tokens print the same ticker, or a Pyth feed with its pair; then, apart and never pickable, the
 *          matching tokens under the liquidity floor, so a creator sees why theirs is missing. A listbox; the input
 *          drives the keyboard (the `op-drop` of the opening box's own search). With the live list (0.3.0): a token's
 *          swaps in 24 hours on Most active, and each token that cannot be opened says why.
 *          Since 0.4.0 a feed shows its price now, when the opening box has read it.
 * Version: 0.4.0 (a feed's price; 0.3.0, the live list; 0.2.0, the feeds and the tabs)
 * Sprint:  43 (finding a token by its ticker)
 */
import { TokenIcon } from "@/features/tokens/token-icon";
import { LIVE, SEARCH, TABS } from "./copy";
import { ageText, priceText, usdShort, type Asset, type Token } from "./model";
import type { Found, TabId } from "./tabs";

function PoolRow({ t, tab, now }: { t: Token; tab: TabId; now: number }) {
  const quotes = [...new Set(t.pools.map((p) => p.quote))].join(" · ");
  const live = t.swaps24 !== undefined;
  const active = live ? LIVE.swaps24(t.swaps24 ?? 0) : SEARCH.vol24(usdShort(t.vol24));
  const extra = t.why
    ? t.why
    : tab === "trending"
      ? active
      : tab === "new"
        ? SEARCH.opened(ageText(t.opened, now))
        : null;
  return (
    <>
      <TokenIcon mint={t.mint} ticker={t.ticker} />
      <span className="ts-o-t">
        <span className="ts-o-h">
          <b>{t.ticker ? `$${t.ticker}` : "Token"}</b>
          {t.name ? <span className="ts-o-name">{t.name}</span> : null}
          <span className="ts-o-usd">
            {usdShort(t.usd)} <small>{quotes}</small>
          </span>
        </span>
        <code className="ts-o-mint">{t.mint}</code>
        {extra ? <span className="ts-o-extra">{extra}</span> : null}
        {t.sameTicker > 1 && t.ticker ? (
          <span className="ts-o-warn">⚠ {SEARCH.sameTicker(t.sameTicker, t.ticker)}</span>
        ) : null}
      </span>
    </>
  );
}

function Row({ a, tab, now }: { a: Asset; tab: TabId; now: number }) {
  if (a.type === "pool") return <PoolRow t={a} tab={tab} now={now} />;
  return (
    <>
      <TokenIcon feed mint="" ticker={a.ticker} />
      <span className="ts-o-t">
        <span className="ts-o-h">
          <b>{a.pair}</b>
          <span className="ts-o-usd">
            {a.price ? `${priceText(a.price)} ` : null}
            <small>{SEARCH.pyth}</small>
          </span>
        </span>
      </span>
    </>
  );
}

const keyOf = (a: Asset) => (a.type === "pool" ? a.mint : a.id);

export function TokenList(props: {
  id: string;
  found: Found;
  tab: TabId;
  now: number;
  active: number;
  onPick: (a: Asset) => void;
  onActive: (i: number) => void;
  /** The live list: its own note for Most active, and the reasons a token cannot be opened. */
  live?: boolean;
}) {
  const { id, found, active, tab, now, live } = props;
  const note = live && tab === "trending" ? LIVE.trending : TABS[tab].note;
  const kinds = new Set(found.hits.map((a) => a.type));
  const first = kinds.has("feed") ? (kinds.has("pool") ? SEARCH.deepestAndPrices : SEARCH.prices) : SEARCH.deepest;
  const head = found.mode === "first" ? (tab === "all" ? first : TABS[tab].label) : SEARCH.matches(found.hits.length);
  const empty = found.hits.length === 0 && found.shallow.length === 0;
  return (
    <div className="op-drop">
      <ul className="op-list" id={`${id}-list`} role="listbox" aria-label={SEARCH.label}>
        {note && found.mode !== "address" ? (
          <li role="presentation" className="ts-note">
            {note}
          </li>
        ) : null}
        {empty ? (
          <li role="presentation" className="ts-none">
            {found.mode === "address" ? SEARCH.noneAddress : SEARCH.none}
          </li>
        ) : null}
        {!empty && found.hits.length === 0 ? (
          <li role="presentation" className="ts-none">
            {SEARCH.noneOpenable}
          </li>
        ) : null}
        {found.hits.length ? (
          <li role="presentation">
            <ul role="group" aria-labelledby={`${id}-g-ok`}>
              <li role="presentation" className="op-grp-h" id={`${id}-g-ok`}>
                {head}
                <em>{SEARCH.openable}</em>
              </li>
              {found.hits.map((a, i) => (
                <li
                  key={keyOf(a)}
                  id={`${id}-o${i}`}
                  role="option"
                  aria-selected={i === active}
                  className="op-o ts-o"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => i !== active && props.onActive(i)}
                  onClick={() => props.onPick(a)}
                >
                  <Row a={a} tab={tab} now={now} />
                </li>
              ))}
            </ul>
          </li>
        ) : null}
        {found.shallow.length ? (
          <li role="presentation">
            <ul role="group" aria-labelledby={`${id}-g-low`}>
              <li role="presentation" className="op-grp-h" id={`${id}-g-low`}>
                {live ? LIVE.shallowHead : SEARCH.shallowHead}
                <em>{SEARCH.shallowWhy}</em>
              </li>
              {found.shallow.map((t) => (
                <li key={t.mint} role="option" aria-selected={false} aria-disabled="true" className="op-o ts-o ts-low">
                  <PoolRow t={t} tab={tab} now={now} />
                </li>
              ))}
            </ul>
          </li>
        ) : null}
      </ul>
    </div>
  );
}
