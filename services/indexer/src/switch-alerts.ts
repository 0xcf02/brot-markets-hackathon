/**
 * Purpose: the switch alert (Sprint 37's "each switch flip: a runbook, an alert and a rollback", lane s37c): every
 *          `ConfigChanged` whose change is Switches (`ConfigChange` 9) and whose masks differ from the config the
 *          previous `ConfigChanged` left (each carries the whole config after its change, spec §6) raises one
 *          `switch_changed` line in the keeper's shape (alerts.ts), naming each feature and kind turned on and off by
 *          name, both masks before and after, and the runbook of every switch that moved
 *          (deploy/vps/runbooks/switch-<name>.md, switch-kinds.md for the kinds). Any other change raises nothing; so
 *          does a Switches change that moves no bit. A flip is the admin multisig's act (decision 7 of 2026-10-31):
 *          the alert says it happened, so a flip nobody planned is seen at once.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 *
 * As the creator's own entry alert, only events the indexer writes after it starts are judged: those in the file at
 * start are marked seen, so a restart or a rebuild repeats no alert.
 */
import { ConfigChange, FEATURES, ReaderKind, type DecodedEvent } from "@brot/sdk/read";

import type { Alerter } from "./alerts";
import { revive, STORED_EVENT, type StoredEvent } from "./codec";
import type { Store } from "./db/store";

/** A feature's name in the alert and its runbook's file, `features_enabled`'s bit by bit (spec §6.1). */
const FEATURE_NAMES: readonly [string, number][] = [
  ["sponsor", FEATURES.sponsor],
  ["seeder", FEATURES.seeder],
  ["turbo", FEATURES.turbo],
  ["voucher", FEATURES.voucher],
  ["credits", FEATURES.credits],
  ["house", FEATURES.house],
  ["usdc", FEATURES.usdc],
  ["co-creator", FEATURES.coCreator],
  ["fornada", FEATURES.fornada],
];
/** A kind's name as scripts/deploy/switch-flip.ts takes it (`PriceTouch` is `price-touch`), bit `1 << kind`. */
const kebab = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const KIND_NAMES: readonly [string, number][] = (
  Object.values(ReaderKind).filter((v) => typeof v === "number") as number[]
).map((kind) => [kebab(ReaderKind[kind]!), 1 << kind] as [string, number]);

export const RUNBOOK_DIR = "deploy/vps/runbooks";
export const featureRunbook = (name: string) => `${RUNBOOK_DIR}/switch-${name}.md`;
export const KINDS_RUNBOOK = `${RUNBOOK_DIR}/switch-kinds.md`;
/** Every runbook the alert may name (the runbook test checks each exists and is in the index). */
export const SWITCH_RUNBOOKS: readonly string[] = [...FEATURE_NAMES.map(([n]) => featureRunbook(n)), KINDS_RUNBOOK];

type Switches = { kindsEnabled: number; featuresEnabled: number };
const NONE: Switches = { kindsEnabled: 0, featuresEnabled: 0 };

/** The names whose bit is in `bits`, and any bit the table does not name as `bit N`. */
function named(bits: number, table: readonly [string, number][]): string[] {
  const out = table.filter(([, bit]) => (bits & bit) !== 0).map(([name]) => name);
  const known = table.reduce((all, [, bit]) => all | bit, 0);
  for (let i = 0; i < 32; i++) if ((bits & ~known & (1 << i)) !== 0) out.push(`bit ${i}`);
  return out;
}

/** What moved between two switch states: names on and off, per mask, and the runbooks to read. */
export function switchDiff(before: Switches, after: Switches) {
  const features = {
    on: after.featuresEnabled & ~before.featuresEnabled,
    off: before.featuresEnabled & ~after.featuresEnabled,
  };
  const kinds = { on: after.kindsEnabled & ~before.kindsEnabled, off: before.kindsEnabled & ~after.kindsEnabled };
  const on = named(features.on, FEATURE_NAMES);
  const off = named(features.off, FEATURE_NAMES);
  const kindsOn = named(kinds.on, KIND_NAMES);
  const kindsOff = named(kinds.off, KIND_NAMES);
  const moved = [...on, ...off].filter((n) => !n.startsWith("bit "));
  const runbooks = [...moved.map(featureRunbook), ...(kinds.on | kinds.off ? [KINDS_RUNBOOK] : [])];
  return { on, off, kindsOn, kindsOff, runbooks, changed: (features.on | features.off | kinds.on | kinds.off) !== 0 };
}

const switchesOf = (event: DecodedEvent): Switches =>
  event.name === "ConfigChanged"
    ? { kindsEnabled: event.data.switches.kindsEnabled, featuresEnabled: event.data.switches.featuresEnabled }
    : NONE;

type Row = StoredEvent & { ord: number };
const keyOf = (r: Row) => `${r.signature}:${r.ix_index}:${r.inner_index}`;

/** Watches the stored `ConfigChanged`; `check` alerts on each new switch flip and returns how many it raised. */
export function switchWatch(store: Store, alerter: Alerter) {
  const query = store.db.query(
    `SELECT ${STORED_EVENT}, ord FROM events WHERE name = 'ConfigChanged' ORDER BY slot, ord, ix_index, inner_index`,
  );
  const seen = new Set((query.all() as Row[]).map(keyOf));
  return {
    check(): number {
      let raised = 0;
      let previous = NONE;
      for (const row of query.all() as Row[]) {
        const event = revive(row);
        const after = switchesOf(event);
        const before = previous;
        previous = after;
        if (seen.has(keyOf(row))) continue;
        seen.add(keyOf(row));
        if (event.name !== "ConfigChanged" || event.data.change !== ConfigChange.Switches) continue;
        const diff = switchDiff(before, after);
        if (!diff.changed) continue;
        const detail = {
          ...{ features_on: diff.on.join(",") || null, features_off: diff.off.join(",") || null },
          ...{ kinds_on: diff.kindsOn.join(",") || null, kinds_off: diff.kindsOff.join(",") || null },
          ...{ features_before: before.featuresEnabled, features_after: after.featuresEnabled },
          ...{ kinds_before: before.kindsEnabled, kinds_after: after.kindsEnabled },
          ...{ runbooks: diff.runbooks.join(","), signature: row.signature, slot: row.slot },
        };
        if (alerter.alert("switch_changed", keyOf(row), detail)) raised += 1;
      }
      return raised;
    },
  };
}
