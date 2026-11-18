/**
 * Purpose: the one planner of a switch flip (V5-PROGRAM-SPEC section 6.1; Sprint 37, lane s37c), pure, shared by the
 *          team panel's switches page and scripts/deploy/switch-flip.ts (which re-exports it, switch-names.ts): the
 *          config's feature bits and kinds by name, the new `features_enabled` and `kinds_enabled` from named switches,
 *          and every refusal before anything is built: an unknown name, a name asked both ways or twice, a switch
 *          already where it is asked to go, a flip that changes nothing, FORNADA on (blocked until the five decisions
 *          deferred on 2026-10-31; FORNADA off is taken as the rollback of an on nobody planned, though it may strand a
 *          waiting rollover: deploy/vps/runbooks/switch-fornada.md, docs/audit/THREAT-MODEL.md §7), USDC with no mint
 *          set or, on mainnet, a mint other than Circle's, and the founders' gates, each by its own flag: PriceTouch
 *          before D4 (the Hermes key), CO_CREATOR before the co-creator judge question, StakeAtLeast before its devnet
 *          YES, DbcGraduated before Q7; CheckinMirror on any cluster since Sprint 44 (retired: no build opens it;
 *          turning it off stays allowed), and PoolPriceAverage and PriceAtClose on mainnet until their audit. These guards live in the off-chain tools only: `admin_set_switches` itself takes any known bit.
 * Version: 0.5.0 (Sprint 44: CheckinMirror retired, refused on; kind 7's mainnet gate is its switch since T-3b;
 *          0.4.0, 2026-11-11: the eighth and ninth kinds, `pool-price-average` and `price-at-close`, devnet only;
 *          0.3.0, the seventh kind, `checkin-mirror`; 0.2.0, the fix round: the gates' flags named after what they
 *          gate, the mainnet USDC mint, the panel's request from two masks)
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { FEATURES, ReaderKind, USDC_MAINNET_MINT } from "@brot/sdk/read";
import type { SwitchesArgs } from "@brot/sdk/tx";

/** The feature switches by the name a flip takes (`features_enabled`'s bits, section 6.1). */
export const FEATURE_NAMES: Readonly<Record<string, number>> = {
  sponsor: FEATURES.sponsor,
  seeder: FEATURES.seeder,
  turbo: FEATURES.turbo,
  voucher: FEATURES.voucher,
  credits: FEATURES.credits,
  house: FEATURES.house,
  usdc: FEATURES.usdc,
  "co-creator": FEATURES.coCreator,
  fornada: FEATURES.fornada,
};

/** The kinds by the name a flip takes (`kinds_enabled`'s bit `1 << kind`). */
export const KIND_NAMES: Readonly<Record<string, ReaderKind>> = {
  "price-touch": ReaderKind.PriceTouch,
  "supply-at-most": ReaderKind.SupplyAtMost,
  "damm-v2-locked-at-least": ReaderKind.DammV2LockedAtLeast,
  "stake-pool-tvl-at-least": ReaderKind.StakePoolTvlAtLeast,
  "stake-at-least": ReaderKind.StakeAtLeast,
  "dbc-graduated": ReaderKind.DbcGraduated,
  "checkin-mirror": ReaderKind.CheckinMirror,
  "pool-price-average": ReaderKind.PoolPriceAverage,
  "price-at-close": ReaderKind.PriceAtClose,
};

/** The bits of a kind mask no name above covers (kinds 9 to 19, or an unknown bit), by `ReaderKind`'s name or number:
 *  the switches page lists them read-only, so a bit set by script is never hidden (Sprint 44). */
export function kindsWithoutToggle(mask: number): string[] {
  const named = new Set<number>(Object.values(KIND_NAMES));
  return Array.from({ length: 32 }, (_, bit) => bit)
    .filter((bit) => ((mask >>> bit) & 1) === 1 && !named.has(bit))
    .map((bit) => (ReaderKind[bit] as string | undefined) ?? `bit ${bit}`);
}

/** A switch's runbook, from the repository's root. */
export const runbookOf = (feature: string | null) =>
  `deploy/vps/runbooks/switch-${feature === null ? "kinds" : feature}.md`;

/** The founders' gates a flip must be told are answered, each by its own flag. */
export type Gates = {
  d4HermesReady: boolean;
  cocreatorJudgeAnswered: boolean;
  stakeAtLeastYesRecorded: boolean;
  dbcGraduatedApproved: boolean;
};
export const NO_GATES: Gates = {
  d4HermesReady: false,
  cocreatorJudgeAnswered: false,
  stakeAtLeastYesRecorded: false,
  dbcGraduatedApproved: false,
};

/** What the chain says about the USDC switch: the config's mint, and whether this is mainnet. */
export type ChainFacts = { usdcMint: string; mainnet: boolean };
const ZERO = "11111111111111111111111111111111";

/** What a flip asks, each a list of names (`--on usdc,co-creator`). */
export type FlipRequest = { on: string[]; off: string[]; kindsOn: string[]; kindsOff: string[] };

export type FlipPlan = FlipRequest & { before: SwitchesArgs; after: SwitchesArgs; runbooks: string[] };

export const kindBit = (kind: ReaderKind) => 1 << kind;

function known(names: string[], table: Readonly<Record<string, unknown>>, what: string) {
  for (const name of names)
    if (!(name in table)) throw new Error(`unknown ${what} "${name}": one of ${Object.keys(table).join(", ")}`);
}

function once(on: string[], off: string[], what: string) {
  const both = on.filter((n) => off.includes(n));
  if (both.length > 0) throw new Error(`${what} ${both.join(", ")} asked both on and off`);
  for (const list of [on, off]) {
    const twice = list.filter((n, i) => list.indexOf(n) !== i);
    if (twice.length > 0) throw new Error(`${what} ${twice.join(", ")} named twice`);
  }
}

/** Why a switch may not go on yet, or null: FORNADA never; USDC by its mint; the gates each by their flag. */
export function gateProblem(name: string, gates: Gates, chain: ChainFacts): string | null {
  if (name === "fornada")
    return "FORNADA is blocked until the five decisions deferred on 2026-10-31: no tool turns it on";
  if (name === "usdc" && chain.usdcMint === ZERO)
    return "USDC: the config has no USDC mint; admin_set_usdc comes first (deploy/vps/runbooks/switch-usdc.md)";
  if (name === "usdc" && chain.mainnet && chain.usdcMint !== USDC_MAINNET_MINT)
    return `USDC on mainnet needs the config's mint to be Circle's USDC (${USDC_MAINNET_MINT}), not ${chain.usdcMint}`;
  if (name === "co-creator" && !gates.cocreatorJudgeAnswered)
    return "CO_CREATOR waits for the co-creator judge question (does a co-creator count as the creator in the judge checks?): pass --cocreator-judge-answered only once the founders answered it";
  if (name === "price-touch" && !gates.d4HermesReady)
    return "PriceTouch (bit 0) waits for gate D4, the Hermes key: pass --d4-hermes-ready only once it is answered";
  if (name === "stake-at-least" && !gates.stakeAtLeastYesRecorded)
    return "StakeAtLeast (bit 4) opens only after its devnet YES is recorded: pass --stake-at-least-yes-recorded with the record";
  if (name === "dbc-graduated" && !gates.dbcGraduatedApproved)
    return "DbcGraduated (bit 5) waits for the founders' Q7 (deploy/mainnet/HOUSE-SCHEDULE-DRAFT.md): pass --dbc-graduated-approved once answered";
  if (name === "checkin-mirror")
    return "CheckinMirror (bit 6) is retired (Sprint 44): no build opens it, whatever its bit says; it can only be turned off";
  if (name === "pool-price-average" && chain.mainnet)
    return "PoolPriceAverage (bit 7) stays off on mainnet until its audit: since T-3b the mainnet build opens it, so its switch is the gate";
  if (name === "price-at-close" && chain.mainnet)
    return "PriceAtClose (bit 8) is devnet only until its audit: the mainnet build refuses to open it";
  return null;
}

/** The new switches from the live ones and the request, after every refusal (module documentation). */
export function planFlip(current: SwitchesArgs, req: FlipRequest, gates: Gates, chain: ChainFacts): FlipPlan {
  known([...req.on, ...req.off], FEATURE_NAMES, "feature");
  known([...req.kindsOn, ...req.kindsOff], KIND_NAMES, "kind");
  once(req.on, req.off, "feature");
  once(req.kindsOn, req.kindsOff, "kind");
  if ([...req.on, ...req.off, ...req.kindsOn, ...req.kindsOff].length === 0)
    throw new Error("name at least one switch: --on, --off, --kinds-on or --kinds-off");
  for (const name of [...req.on, ...req.kindsOn]) {
    const problem = gateProblem(name, gates, chain);
    if (problem) throw new Error(problem);
  }
  let { featuresEnabled: features, kindsEnabled: kinds } = current;
  const flip = (mask: number, bit: number, on: boolean, name: string) => {
    if (((mask & bit) !== 0) === on) throw new Error(`${name} is already ${on ? "on" : "off"}: nothing to flip`);
    return on ? mask | bit : mask & ~bit;
  };
  for (const n of req.on) features = flip(features, FEATURE_NAMES[n]!, true, n);
  for (const n of req.off) features = flip(features, FEATURE_NAMES[n]!, false, n);
  for (const n of req.kindsOn) kinds = flip(kinds, kindBit(KIND_NAMES[n]!), true, n);
  for (const n of req.kindsOff) kinds = flip(kinds, kindBit(KIND_NAMES[n]!), false, n);
  const after = { kindsEnabled: kinds >>> 0, featuresEnabled: features >>> 0 };
  if (after.kindsEnabled === current.kindsEnabled && after.featuresEnabled === current.featuresEnabled)
    throw new Error("the flip changes nothing");
  const kindsTouched = req.kindsOn.length + req.kindsOff.length > 0;
  const runbooks = [...req.on, ...req.off].map(runbookOf).concat(kindsTouched ? [runbookOf(null)] : []);
  return { before: current, after, ...req, runbooks };
}

/** The request that turns `now` into `wanted` (the panel's toggles), by name; a bit no name holds is ignored. */
export function requestBetween(now: SwitchesArgs, wanted: SwitchesArgs): FlipRequest {
  const moved = (table: Readonly<Record<string, number>>, a: number, b: number, bitOf: (v: number) => number) => ({
    on: Object.keys(table).filter((n) => (b & bitOf(table[n]!)) !== 0 && (a & bitOf(table[n]!)) === 0),
    off: Object.keys(table).filter((n) => (a & bitOf(table[n]!)) !== 0 && (b & bitOf(table[n]!)) === 0),
  });
  const f = moved(FEATURE_NAMES, now.featuresEnabled, wanted.featuresEnabled, (v) => v);
  const k = moved(KIND_NAMES, now.kindsEnabled, wanted.kindsEnabled, (v) => 1 << v);
  return { on: f.on, off: f.off, kindsOn: k.on, kindsOff: k.off };
}

/** Whether a name may be turned on by a tool with no gate flag at all (the panel): FORNADA and the gated kinds not. */
export const panelMayTurnOn = (name: string, chain: ChainFacts): boolean => gateProblem(name, NO_GATES, chain) === null;
