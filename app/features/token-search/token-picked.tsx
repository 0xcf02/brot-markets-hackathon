/**
 * Purpose: the token once picked (Sprint 43 §6, §7.1): the whole label (icon, ticker, mint with copy and explorer),
 *          the warning when other tokens print the same ticker, and its pools to choose from, deepest first, each with
 *          its quote, liquidity and address; a pool under the floor is shown and cannot be chosen. "Change" goes back
 *          to the search.
 * Version: 0.1.0 (prototype)
 * Sprint:  43 (finding a token by its ticker), prototype
 */
"use client";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Notice } from "@/components/ui/notice";
import { AddressLinks } from "@/features/tokens/address-links";
import { TokenLabel } from "@/features/tokens/token-label";
import { PICKED } from "./copy";
import { FLOOR_USD, usdShort, type Token } from "./model";

export function TokenPicked(props: {
  token: Token;
  pool: string;
  onPool: (pool: string) => void;
  onChange: () => void;
}) {
  const { token, pool } = props;
  return (
    <div className="ts-picked">
      <div className="ts-picked-h">
        <span className="op-label">{PICKED.title}</span>
        <Button variant="quiet" small onClick={props.onChange}>
          {PICKED.change}
        </Button>
      </div>
      <TokenLabel token={{ mint: token.mint, ticker: token.ticker, reviewed: null }} className="ts-picked-label" />
      {token.name ? <small className="ts-picked-name">{token.name}</small> : null}
      {token.sameTicker > 1 && token.ticker ? (
        <Notice tone="warn">{PICKED.sameTicker(token.sameTicker - 1, token.ticker)}</Notice>
      ) : null}
      <fieldset className="ts-pools">
        <legend className="op-label">
          {PICKED.poolsHead} <span className="text-dim">· {PICKED.poolsHint}</span>
        </legend>
        {token.pools.map((p) => {
          const low = p.usd < FLOOR_USD;
          return (
            <label key={p.address} className={cx("op-feed ts-pool", p.address === pool && "on", low && "ts-low")}>
              <input
                type="radio"
                name={`pool-${token.mint}`}
                className="sr-only"
                checked={p.address === pool}
                disabled={low}
                onChange={() => props.onPool(p.address)}
              />
              <span className="ts-pool-t">
                <b>{PICKED.pool(p.quote)}</b>
                <small>
                  {usdShort(p.usd)}
                  {low ? ` · ${PICKED.belowFloor}` : ""}
                </small>
              </span>
              <AddressLinks address={p.address} label={`${PICKED.pool(p.quote)} address`} />
            </label>
          );
        })}
      </fieldset>
    </div>
  );
}
