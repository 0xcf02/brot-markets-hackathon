/**
 * Purpose: the asset picked in the opening box's first search, and the questions it can be asked (asset-pick.ts): the
 *          token whole (icon, ticker, mint with copy and explorer) or the Pyth pair with its price, the warning when
 *          other tokens print the same ticker, then one choice per question; the one the box holds is marked, and
 *          none is when another kind was picked below. "Change" goes back to the search.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker), outside the plan: the founder's "todas as perguntas" (2026-11-12)
 */
"use client";

import { useId } from "react";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Notice } from "@/components/ui/notice";
import { TokenIcon } from "@/features/tokens/token-icon";
import { TokenLabel } from "@/features/tokens/token-label";
import { questionsOf, type AssetQuestion, type Picked } from "./asset-pick";
import { ASSET, PICKED, QUESTION } from "./copy";
import { priceText } from "./model";

function nameOf(picked: Picked): string {
  if ("feed" in picked) return picked.feed.pair;
  return picked.token.ticker ? `$${picked.token.ticker}` : "this token";
}

export function AssetAsk(props: {
  picked: Picked;
  kind: string;
  onQuestion: (q: AssetQuestion) => void;
  onChange: () => void;
}) {
  const { picked, kind } = props;
  const id = useId();
  return (
    <div className="ts-picked" data-asset-picked>
      <div className="ts-picked-h">
        <span className="op-label" id={`${id}-h`}>
          {ASSET.ask(nameOf(picked))}
        </span>
        <Button variant="quiet" small onClick={props.onChange}>
          {ASSET.change}
        </Button>
      </div>
      {"feed" in picked ? (
        <p className="ts-picked-label flex items-center gap-2">
          <TokenIcon feed mint="" ticker={picked.feed.ticker} />
          <b>{picked.feed.pair}</b>
          <small className="text-dim">
            {picked.feed.price ? `${priceText(picked.feed.price)} · ` : ""}
            {ASSET.pyth}
          </small>
        </p>
      ) : (
        <>
          <TokenLabel
            token={{ mint: picked.token.mint, ticker: picked.token.ticker, reviewed: null }}
            className="ts-picked-label"
          />
          {picked.token.sameTicker > 1 && picked.token.ticker ? (
            <Notice tone="warn">{PICKED.sameTicker(picked.token.sameTicker - 1, picked.token.ticker)}</Notice>
          ) : null}
        </>
      )}
      <fieldset className="ts-pools" aria-labelledby={`${id}-h`}>
        {questionsOf(picked).map((q) => (
          <label key={q} className={cx("op-feed ts-pool", kind === q && "on")}>
            <input
              type="radio"
              name={`${id}-q`}
              className="sr-only"
              checked={kind === q}
              onChange={() => props.onQuestion(q)}
            />
            <span className="ts-pool-t">
              <b>{QUESTION[q].title}</b>
              <small>{QUESTION[q].sub}</small>
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
