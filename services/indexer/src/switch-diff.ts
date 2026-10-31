/**
 * Purpose: the names and the difference of two switch states, for the indexer's switch and voucher alerts
 *          (switch-alerts.ts, voucher-alerts.ts; Sprint 37 lane s37c): each feature's name as
 *          scripts/deploy/switch-flip.ts takes it and its runbook (deploy/vps/runbooks/switch-<name>.md, switch-kinds.md
 *          for the kinds), each kind's, and what moved: names on and off per mask, any bit no name holds as `bit N`.
 * Version: 0.1.0 (moved out of switch-alerts.ts in the fix round)
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { FEATURES, ReaderKind } from "@brot/sdk/read";

export type Switches = { kindsEnabled: number; featuresEnabled: number };
export const NO_SWITCHES: Switches = { kindsEnabled: 0, featuresEnabled: 0 };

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
