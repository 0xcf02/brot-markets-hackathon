/**
 * Purpose: the pot's creation box's fields (split from ./pot-open-box.tsx in Sprint 52): the shape the opener asks, the prices,
 *          the days to the deadline and the bounds of a ranges question; the four formats of Sprint 51 add their own below
 *          (./fields-formats.tsx). Only the shapes the wallet is offered are listed (./plan.ts), so none of a hidden format shows.
 * Version: 0.1.0
 * Sprint:  50 (lane qw); 52
 */
import { POT_COPY } from "../pot/copy";
import { FORMATS_OPEN, SHAPE_LABELS_NEW } from "../pot/copy-open-formats";
import type { PotShape } from "../pot/gate";
import { FormatFieldsView } from "./fields-formats";
import { priceChoices, type PotDraft } from "./question";

const SHAPE_LABELS: Record<PotShape, string> = {
  rises: "Which rises most",
  falls: "Which falls most",
  ranges: "Where a price closes",
  slot: "Where the network's pace lands",
  ...SHAPE_LABELS_NEW,
};

const FIELD = "min-h-9 rounded-sm border border-line bg-transparent px-2 text-sm text-text";

/** The legend over the prices a shape picks from, `null` where the shape names its prices elsewhere or none. */
const LEGENDS: Partial<Record<PotShape, string>> = {
  rises: "Prices (3 to 8)",
  falls: "Prices (3 to 8)",
  ranges: "Price",
  // The four formats' legends are drawn from the approval table (../pot/copy-open-formats.ts), so a change there is a change here.
  count: FORMATS_OPEN.count.legend,
  rank: FORMATS_OPEN.rank.legend,
};

export function Fields(props: { draft: PotDraft; set: (d: PotDraft) => void; offered: PotShape[] }) {
  const { draft, set } = props;
  const ranges = draft.shape === "ranges";
  const slot = draft.shape === "slot";
  const legend = LEGENDS[draft.shape];
  const toggle = (symbol: string) =>
    set({
      ...draft,
      tickers: draft.tickers.includes(symbol) ? draft.tickers.filter((s) => s !== symbol) : [...draft.tickers, symbol],
    });
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-3 text-sm">
        {props.offered.map((shape) => (
          <label key={shape} className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name="pot-shape"
              checked={draft.shape === shape}
              onChange={() => set({ ...draft, shape })}
            />
            {SHAPE_LABELS[shape]}
          </label>
        ))}
      </div>
      {legend === undefined ? null : (
        <fieldset className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
          <legend className="text-xs text-muted">{legend}</legend>
          {priceChoices().map((c) => (
            <label key={c.symbol} className="flex cursor-pointer items-center gap-1">
              <input
                type={ranges ? "radio" : "checkbox"}
                name="pot-ticker"
                checked={draft.tickers.includes(c.symbol)}
                onChange={() => (ranges ? set({ ...draft, tickers: [c.symbol] }) : toggle(c.symbol))}
              />
              {c.name}
            </label>
          ))}
        </fieldset>
      )}
      {slot || draft.shape === "when" ? null : (
        <label className="grid gap-1 text-xs text-muted">
          Days to the deadline
          <input
            value={draft.days}
            inputMode="numeric"
            onChange={(e) => set({ ...draft, days: e.target.value })}
            className={`${FIELD} w-24`}
          />
        </label>
      )}
      {ranges || slot ? (
        <label className="grid gap-1 text-xs text-muted">
          {slot ? POT_COPY.open.boundsMs : POT_COPY.open.boundsUsd}
          <input value={draft.bounds} onChange={(e) => set({ ...draft, bounds: e.target.value })} className={FIELD} />
        </label>
      ) : null}
      <FormatFieldsView draft={draft} set={set} shape={draft.shape} />
    </div>
  );
}
