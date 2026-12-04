/**
 * Purpose: the keeper's kind 19 Cake duties assembled at start (Sprint 47, lane qs), so main.ts only wires them: Pyth's
 *          service from its settings (config-hermes.ts), which never stop the keeper: a refused setting turns the price
 *          records off with one alert [ORCH 2026-11-24, decision 23]; the rent of a new account read once per size; a
 *          new keypair per posted account; a random receiver treasury, as Pyth's own clients pick one; the devnet
 *          build's recordable feeds; the duties' runner (cake-runner.ts), backstop-only with KEEPER_CAKE=off, which
 *          reads no setting; and the contest's proofs for a kind 19 stage-1 re-read (stage1-proofs.ts), posted only
 *          when the contest may send, through the landing the caller gives at that moment.
 * Version: 0.2.0 (the fix round: never a throw, the runner, the backstop-only mode, the recordable feeds; 0.1.0)
 * Sprint:  47 (lane qs)
 */
import { generateKeyPairSigner, type Address, type TransactionSigner } from "@solana/kit";
import { decodeCake, fetchRaw, PROGRAM_ID, readChainTime, rentExemptMinimum, type SolanaRpc } from "@brot/sdk/read";

import type { Alerter } from "./alert";
import type { CakeDutyDeps } from "./cake-duty";
import { createCakeMemory } from "./cake-memory";
import { createCrossings } from "./crossing-duty";
import { createPaceCache, measurePace } from "./slot-pace";
import type { PriceDeps } from "./cake-price";
import { recordableDevnetFeeds } from "./cake-rules";
import { createCakeRunner } from "./cake-runner";
import { loadHermesSettings, type HermesSetup } from "./config-hermes";
import type { LandingContext } from "./landing";
import type { UsdcState } from "./usdc-state";
import { hermesClient } from "./pyth-hermes";
import { keepUnread } from "./claim-unread";
import { setCallBudget, type CallBudget } from "./call-budget";
import { setPerDay, perDayFromEnv } from "./guess-budget";
import { capFromEnv } from "./race-cap";
import { loadRaceState, saveRaceState } from "./race-state";
import type { PotAt } from "./pot-chain";
import { planPage } from "./pot-reread-page";
import { rereadProofs } from "./stage1-proofs";

export function cakeSetup(o: {
  rpc: SolanaRpc;
  /** Sprint 54 (fix round): lane W's client: the crossing's Clock reads and the stage-1 re-read's proof reads ride W (default `rpc`: tests, no day). */
  wRpc?: SolanaRpc;
  payer: TransactionSigner;
  alerter: Pick<Alerter, "alert">;
  log: CakeDutyDeps["log"];
  landingFor: () => LandingContext;
  /** KEEPER_CAKE: `off` keeps only the 30-day backstop's resolution. */
  off: boolean;
  /** Sprint 53's fix round (D27): the day's call budget main.ts counts the transport with; absent: no budget holds anything (tests). */
  calls?: CallBudget;
  /** The keeper's cluster: devnet's build records only its `RECORDABLE` feeds. */
  cluster: string;
  setup?: HermesSetup;
  /** Sprint 50: KEEPER_SETTLE: the pots' tally, snapshot, payments and close are sent only when it is on. */
  settle?: boolean;
  /** Sprint 50: the USDC recipients' memory the settlement shares, so a pot's escrows are released by the same tail. */
  usdc?: UsdcState;
  /** KEEPER_RACE_STATE: where the races' scan state is kept (default: the environment's; empty: in memory only). */
  raceState?: string;
  /** The keeper's send gate (main.ts): a standby arms no crossing and reads no Clock for one (red team D9). Absent: always. */
  active?: () => boolean;
}) {
  const setup: HermesSetup = o.off ? { off: true } : (o.setup ?? loadHermesSettings());
  if ("refused" in setup) o.alerter.alert("cake_feed_unfetchable", "config", { why: setup.refused });
  const wRpc = o.wRpc ?? o.rpc;
  const rents = new Map<number, bigint>();
  const price: Omit<PriceDeps, "landing"> | null =
    "settings" in setup
      ? {
          hermes: hermesClient(setup.settings),
          async rent(space) {
            if (!rents.has(space)) rents.set(space, await rentExemptMinimum(o.rpc, space));
            return rents.get(space)!;
          },
          newSigner: () => generateKeyPairSigner(),
          treasuryId: () => crypto.getRandomValues(new Uint8Array(1))[0]!,
        }
      : null;
  // Sprint 51's fix round: a race's frontier and holes survive a restart in KEEPER_RACE_STATE (race-state.ts), when set.
  const racePath = o.raceState ?? process.env.KEEPER_RACE_STATE ?? "";
  const meta = { program: String(PROGRAM_ID), cluster: o.cluster }; // a file of another program or cluster is ignored
  // Sprint 52: the races' scans share a request cap and a 429 pause on the key the pusher shares (KEEPER_RACE_REQUESTS_PER_MIN).
  const memory = createCakeMemory(racePath ? loadRaceState(racePath, o.log, meta) : undefined, capFromEnv());
  if (o.calls) setCallBudget(memory, o.calls);
  setPerDay(memory, perDayFromEnv()); // Sprint 53 (M2): KEEPER_GUESS_PASS_SENDS_PER_DAY, refused outside 20 to 1,000
  if (racePath) memory.persistRace = () => saveRaceState(racePath, memory.race, o.log, meta);
  if (racePath) keepUnread(memory, `${racePath}.claims`, meta, o.log); // the claim's unread hour survives a restart (claim-unread.ts)
  const duty: CakeDutyDeps = {
    memory,
    alerter: o.alerter,
    price,
    log: o.log,
    backstopOnly: o.off,
    recordable: o.cluster === "mainnet" ? null : recordableDevnetFeeds(),
  };
  // Sprint 51: F9's Clock crossings, aimed by the pace the node measures (slot-pace.ts), through the runner's landing.
  const pace = createPaceCache(
    () => measurePace(o.rpc),
    Date.now,
    (problem, detail) => void o.alerter.alert("clock_duty_degraded", `${problem}:pace`, { reason: problem, ...detail }),
  );
  duty.crossings = o.off
    ? null
    : createCrossings({
        ...{ readClock: () => readChainTime(wRpc), pace: (maxAgeMs) => pace.get(maxAgeMs) },
        ...{ alerter: o.alerter, log: o.log, ...(o.active ? { active: o.active } : {}) },
        alert: (reason, campaign, detail) =>
          void o.alerter.alert("clock_duty_degraded", `${reason}:${campaign}`, { reason, campaign, ...detail }),
      });
  duty.pot = o.settle
    ? { memory: duty.memory, alerter: o.alerter, log: o.log, ...(o.usdc ? { usdc: o.usdc } : {}) }
    : null;
  const cakeProofs = async (cakeAt: Address, mayPost: boolean) => {
    const raw = await fetchRaw(wRpc, cakeAt);
    if (!raw) return null;
    const deps = price ? { ...price, landing: o.landingFor() } : null;
    return rereadProofs(deps, wRpc, o.payer.address, cakeAt, decodeCake(raw), mayPost);
  };
  // Sprint 55: a contested pot's page of proofs (pot-reread-page.ts), from the keeper's own posted accounts and memory.
  const potPage = async (at: PotAt, mayPost: boolean) =>
    planPage({ deps: price ? { ...price, landing: o.landingFor() } : null, rpc: wRpc, writer: o.payer.address, memory, mayPost }, at);
  const prices = o.off ? "off (KEEPER_CAKE)" : "settings" in setup ? "on" : "refused" in setup ? setup.refused : "off";
  return {
    runner: createCakeRunner(duty),
    crossings: duty.crossings ?? null,
    cakeProofs,
    potPage,
    hermesOrigin: "settings" in setup ? new URL(setup.settings.url).origin : null,
    prices,
  };
}
