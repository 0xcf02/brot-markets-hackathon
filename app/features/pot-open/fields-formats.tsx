/**
 * Purpose: the creation box's fields for Sprint 51's four formats (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11 and 14; Sprint 52,
 *          the shapes Sprint 51 carried): a target, a way and a price for each of two to four prices ("which gets there first"),
 *          the dates and the slot or epoch of "when it happens", a count's ranges, direction and smallest change ("how many"),
 *          and the hint under each. The words are ../pot/copy-open-formats.ts's, every one [PROP]. Drawn only for a shape the
 *          wallet is offered (./plan.ts), so nothing of it is on the page while the format's bit is off.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import type { PotShape } from "../pot/gate";
import { FORMATS_OPEN } from "../pot/copy-open-formats";
import type { FormatFields } from "./format-fields";
import { priceChoices, type PotDraft } from "./question";

const FIELD = "min-h-9 rounded-sm border border-line bg-transparent px-2 text-sm text-text";
const LABEL = "grid gap-1 text-xs text-muted";

type Props = { draft: PotDraft; set: (d: PotDraft) => void };

const Hint = ({ hint }: { hint: readonly [string, string] }) => (
  <p className="text-xs text-muted">
    {hint[0]} {hint[1]}
  </p>
);

function Race({ draft, set }: Props) {
  const f = draft.f;
  const change = (race: FormatFields["race"], more: Partial<FormatFields> = {}) =>
    set({ ...draft, f: { ...f, ...more, race } });
  const percent = f.raceMode === "percent";
  const words = FORMATS_OPEN.race;
  return (
    <div className="grid gap-3" data-testid="pot-open-race">
      <div className="flex flex-wrap gap-3 text-sm">
        {(["price", "percent"] as const).map((mode) => (
          <label key={mode} className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name="pot-race-mode"
              checked={f.raceMode === mode}
              onChange={() => change(f.race, { raceMode: mode })}
            />
            {words.mode[mode]}
          </label>
        ))}
      </div>
      <fieldset className="grid gap-2">
        <legend className="text-xs text-muted">{words.legend}</legend>
        {f.race.map((row, i) => {
          const edit = (more: Partial<typeof row>) => change(f.race.map((r, j) => (j === i ? { ...r, ...more } : r)));
          return (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <select
                aria-label={`Price ${i + 1}`}
                value={row.ticker}
                onChange={(e) => edit({ ticker: e.target.value })}
                className={FIELD}
              >
                {priceChoices().map((c) => (
                  <option key={c.symbol} value={c.symbol}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                aria-label={`Way ${i + 1}`}
                value={row.up ? "up" : "down"}
                onChange={(e) => edit({ up: e.target.value === "up" })}
                className={FIELD}
              >
                {(["up", "down"] as const).map((way) => (
                  <option key={way} value={way}>
                    {words.way[percent ? "percent" : "price"][way]}
                  </option>
                ))}
              </select>
              <label className={LABEL}>
                {words.target[percent ? "percent" : "price"]}
                <input
                  value={row.target}
                  inputMode="decimal"
                  onChange={(e) => edit({ target: e.target.value })}
                  className={`${FIELD} w-32`}
                />
              </label>
              {f.race.length > 2 ? (
                <button
                  type="button"
                  className="text-xs underline"
                  onClick={() => change(f.race.filter((_, j) => j !== i))}
                >
                  {words.remove}
                </button>
              ) : null}
            </div>
          );
        })}
        {f.race.length < 4 ? (
          <button
            type="button"
            className="justify-self-start text-xs underline"
            onClick={() => {
              // The first price not already asked: adding the same one again would be a gap, not a question.
              const free = priceChoices().find((c) => !f.race.some((r) => r.ticker === c.symbol)) ?? priceChoices()[0]!;
              change([...f.race, { ticker: free.symbol, up: true, target: "" }]);
            }}
          >
            {words.add}
          </button>
        ) : null}
      </fieldset>
      <Hint hint={words.hint} />
      {percent ? <Hint hint={words.percentHint} /> : null}
    </div>
  );
}

function When({ draft, set }: Props) {
  const f = draft.f;
  const words = FORMATS_OPEN.when;
  const edit = (more: Partial<FormatFields>) => set({ ...draft, f: { ...f, ...more } });
  return (
    <div className="grid gap-3" data-testid="pot-open-when">
      <div className="flex flex-wrap gap-3 text-sm">
        {(["slot", "epoch"] as const).map((kind) => (
          <label key={kind} className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name="pot-when-kind"
              checked={f.whenKind === kind}
              onChange={() => edit({ whenKind: kind })}
            />
            {words.kind[kind]}
          </label>
        ))}
      </div>
      <label className={LABEL}>
        {words[f.whenKind]}
        <input
          value={f.whenValue}
          inputMode="numeric"
          onChange={(e) => edit({ whenValue: e.target.value })}
          className={`${FIELD} w-40`}
        />
      </label>
      <label className={LABEL}>
        {words.periods}
        <input value={f.periods} onChange={(e) => edit({ periods: e.target.value })} className={FIELD} />
      </label>
      <label className={LABEL}>
        {words.until}
        <input value={f.until} onChange={(e) => edit({ until: e.target.value })} className={`${FIELD} w-40`} />
      </label>
      <Hint hint={words.hint} />
    </div>
  );
}

function Count({ draft, set }: Props) {
  const f = draft.f;
  const words = FORMATS_OPEN.count;
  const edit = (more: Partial<FormatFields>) => set({ ...draft, f: { ...f, ...more } });
  return (
    <div className="grid gap-3" data-testid="pot-open-count">
      <div className="flex flex-wrap gap-3 text-sm">
        {([true, false] as const).map((higher) => (
          <label key={String(higher)} className="flex cursor-pointer items-center gap-1.5">
            <input type="radio" name="pot-count-way" checked={f.higher === higher} onChange={() => edit({ higher })} />
            {words.way[higher ? "higher" : "lower"]}
          </label>
        ))}
      </div>
      <label className={LABEL}>
        {words.edges}
        <input value={f.edges} onChange={(e) => edit({ edges: e.target.value })} className={FIELD} />
      </label>
      <label className={LABEL}>
        {words.change}
        <input
          value={f.minChange}
          inputMode="decimal"
          onChange={(e) => edit({ minChange: e.target.value })}
          className={`${FIELD} w-32`}
        />
      </label>
      <Hint hint={words.hint} />
    </div>
  );
}

/** What a shape of the four formats adds under the prices and the days; nothing for any other shape. */
export function FormatFieldsView(props: Props & { shape: PotShape }) {
  if (props.shape === "race") return <Race {...props} />;
  if (props.shape === "when") return <When {...props} />;
  if (props.shape === "count") return <Count {...props} />;
  if (props.shape === "rank") return <Hint hint={FORMATS_OPEN.rank.hint} />;
  return null;
}
