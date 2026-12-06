/**
 * Purpose: `checkPotJoin`, the SDK's mirror of `pot_join`'s rules for the preview (QUESTION-FORMATS-SPEC 1.0.5 sections
 *          3.4, 4.3, 7.1, 7.5 and 7.9; programs/brot-markets/src/instructions/pots/{join_core,join_slots}.rs): from the
 *          pot, its Cake, the baker's entry on the answer, the config and the chain's clock, the first refusal the
 *          program would return, or the return estimate the join will be checked against. The program decides (A-10).
 * Version: 0.3.1 (Sprint 57: rule 3's role keys; 0.3.0, Sprint 50: `weighAt`, the floor at a later landing time; 0.2.0, the fix round: the estimate is a floor,
 *          weighted by the join's own time; 0.1.0)
 * Sprint:  49 (lane qw: the pot in the SDK); 50; 57
 *
 * Order, as `join_core.rs` runs it after its slot checks: the pot's own Cake (`CakeMismatch`); `Open` (`PotNotOpen`);
 * the answer one of the question's (`AnswerOutOfRange`; a guess pot's join is Sprint 52's, `InstructionNotBuilt`) and no
 * guess on any other pot (`BadInstructionData`); before the entry close (`EntriesClosed`); the lock, the Cake no longer
 * `Open` or an event recorded (`PotLocked`); a house pot's refused keys (`OperatorCannotJoin`); rule 3's role keys (Sprint 57,
 * ./role-keys.ts); the pause; the pot's
 * minimum, applied to each join; the Turbo the baker signs for; the entry total the baker signs; the estimate
 * (`pot_estimate_bps`, a floor weighted by the join's own time). A wallet may back several answers: its other entries are not looked at.
 * The voucher join (58) has its own rules and no preparation here, as a campaign's has none.
 */
import type { Cake, Pot, PotEntry } from "../../idl/generated/accounts";
import { CakeState, Format, SubjectSource } from "../../idl/generated/types";
import type { FetchedAccount } from "../quote";
import { checkRaceJoin, checkWhenUnlocked, rangesClockReached } from "./pot-join-race";
import { onGuessGrid } from "./pot-guess-grid";
import { roleKeysCannotJoin } from "./role-keys";
import { isTeamKey, type GlobalConfig } from "../accounts";
import { POT_FLAGS } from "../accounts-questions";
import { OperatingLevel, Status } from "../constants";
import { isRefusal, refuse, type BrotRefusal } from "../errors";
import { maxBig } from "../math/integers";
import { potEstimateBps } from "../math/pot-estimate";
import { guessEstimateBps } from "../math/pot-guess-estimate";
import { curveWeight, weightedAmount } from "../math/pot-weight";
import { turboOf, turboSurcharge } from "../math/turbo";

export type PotJoinCheckInput = {
  pot: Pot;
  /** The pot's address, and the Cake as the join's slot names it. */
  potAddress: string;
  cakeAddress: string;
  cake: Cake;
  config: GlobalConfig;
  /** The baker's `PotEntry` on this answer, or `null` before its first join to it. */
  entry: PotEntry | null;
  /** Chain time, never the device's (A-7). */
  now: bigint;
  /**
   * The Clock's epoch: a Clock question (F5) locks when the epoch it measures is over, at E + 1's start
   * (`join_slots.rs` `clock_unlocked`: `PotLocked`). Left out, the check is not made (the program makes it).
   */
  epoch?: bigint;
  /** The Clock's slot (Sprint 51): F9 locks at its slot or epoch target, a race's accounts are fresh by slot. Left out, those checks are not made. */
  slot?: bigint;
  /** A race on Pyth prices: each subject's sponsored price account the join passes (read as they stand), and the addresses expected (`raceJoinAccounts`). */
  lives?: readonly (FetchedAccount | null)[];
  expectedLives?: readonly string[];
  baker: string;
  answer: number;
  amount: bigint;
  /** What the client will sign; omit to learn the estimate first. */
  minReturnBps?: number;
  expectedEntryTotal?: bigint;
  maxTurboLamports?: bigint;
  /** The Turbo at its exact surcharge, which overrides `maxTurboLamports`; a surcharge of 0 is refused. */
  turbo?: boolean;
  /** A guess pot's guess; any other pot refuses a guess (`BadInstructionData`). */
  guess?: bigint;
  /**
   * A preparation signs the floor of the join as it may land a margin later (Sprint 50, I2): the weight is taken at this
   * time, never before `now` and never past the last second of the entry period, where the program still accepts a join.
   */
  weighAt?: bigint;
};

export type PotJoinCheck =
  | {
      ok: true;
      estimateBps: bigint;
      isFirst: boolean;
      expectedEntryTotal: bigint;
      joinIndex: number;
      /** The Turbo surcharge the join pays on top of the amount, at the pot's copied rate (0: none). */
      turbo: bigint;
    }
  | { ok: false; refusal: BrotRefusal };

const ZERO = "11111111111111111111111111111111";
const sum = (xs: readonly bigint[]) => xs.reduce((a, b) => a + b, 0n);

function check(i: PotJoinCheckInput): Extract<PotJoinCheck, { ok: true }> {
  const { pot, cake, config, baker } = i;
  if (i.cakeAddress !== pot.cake) refuse("CakeMismatch");
  if (pot.status !== Status.Open) refuse("PotNotOpen");
  // A guess pot (Sprint 52) holds no answers and takes answer 0 only, with the wallet's guess; any other pot reads no guess.
  const guessPot = pot.answerCount === 0;
  const inRange = guessPot ? i.answer === 0 : i.answer < pot.answerCount;
  if (!inRange) refuse("AnswerOutOfRange");
  if (!guessPot && (i.guess ?? 0n) !== 0n) refuse("BadInstructionData");
  if (i.now >= pot.entriesCloseAt) refuse("EntriesClosed");
  if (cake.state !== CakeState.Open || cake.infoAt !== 0n) refuse("PotLocked");
  // F5's lock only (`clock_unlocked`): F9's Clock lock reads its own target (`join_race::when_unlocked`).
  if (i.epoch !== undefined && rangesClockReached(cake, i.epoch)) refuse("PotLocked");
  // Sprint 51: F9 locks when the Clock reaches its target; a race reads each subject's price (`join_race.rs`, ./pot-join-race.ts).
  if (i.slot !== undefined && i.epoch !== undefined) checkWhenUnlocked(cake, { slot: i.slot, epoch: i.epoch });
  if (i.slot !== undefined && i.lives !== undefined)
    checkRaceJoin(
      cake,
      i.lives,
      i.expectedLives ?? [],
      { slot: i.slot, unixTimestamp: i.now },
      config.params.campaignMaxAge,
    );
  const named = (key: string) => key !== ZERO && key === baker;
  const houseKey = named(config.roles.houseOpener) || named(config.admin) || isTeamKey(config, baker);
  if (
    (pot.flags & POT_FLAGS.house) !== 0 &&
    (houseKey || baker === pot.creator || cake.operators.includes(baker as never))
  )
    refuse("OperatorCannotJoin");
  // The guess lies on the question's grid, inside its range (`join_guess::grid_ok`, after the house keys and before the pause).
  const grid = { min: cake.content.guessMin, max: cake.content.guessMax, step: cake.content.guessStep };
  if (guessPot && !onGuessGrid(grid, i.guess ?? 0n)) refuse("GuessOffGrid");
  // Sprint 57, rule 3: a role key never joins (6403 to 6408), after the house pot's keys and the grid, before the pause.
  roleKeysCannotJoin(config, baker);
  if (config.operatingLevel !== OperatingLevel.Normal) refuse("JoinWhilePaused");
  if (i.amount < pot.minEntryLamports) refuse("BelowCampaignMinEntry");
  const asked = i.turbo ? maxBig(turboSurcharge(i.amount, pot.turboSurchargeBps), 1n) : undefined;
  const turbo = turboOf(
    asked ?? i.maxTurboLamports ?? 0n,
    i.amount,
    pot.turboSurchargeBps,
    config.switches.featuresEnabled,
  );
  const total = i.entry?.amount ?? 0n;
  if ((i.expectedEntryTotal ?? total) !== total) refuse("EntryTotalMismatch");
  // The wallet's one guess: set by its first join, the same on every later one (`join_guess::place`).
  if (guessPot && i.entry !== null && i.entry.guess !== (i.guess ?? 0n)) refuse("GuessAlreadySet");
  const slot = i.answer;
  const own = i.amount + (pot.books.pool[slot] ?? 0n);
  const others = sum(pot.books.pool) - (pot.books.pool[slot] ?? 0n);
  const prizes = pot.prizeLamports + sum(pot.sponsors.map((s) => s.amount));
  const first = pot.firstBaker === ZERO && own + others === i.amount ? baker : pot.firstBaker;
  const isFirst = first === baker;
  // The join weighs by its own time (`curve_weight` at the chain's clock), as the floor `pot_estimate_bps` holds it to.
  const lastSecond = pot.entriesCloseAt - 1n;
  const weighAt =
    i.weighAt === undefined || i.weighAt <= i.now ? i.now : i.weighAt < lastSecond ? i.weighAt : lastSecond;
  const weight = curveWeight(pot.opensAt, pot.entriesCloseAt, weighAt);
  const weighted = weightedAmount(i.amount, weight);
  const estimateBps = guessPot
    ? guessEstimateBps(i.amount, weighted, pot.oneSidedFeeBps, isFirst)
    : potEstimateBps({
        amount: i.amount,
        weighted: weightedAmount(i.amount, weight),
        answerAfter: own,
        others,
        prizes,
        feeBps: pot.feeBps,
        feeCapBps: pot.feeCapBps,
        oneSidedFeeBps: pot.oneSidedFeeBps,
        creatorShareBps: pot.creatorShareBps,
        isFirst,
      });
  if (estimateBps < BigInt(i.minReturnBps ?? 0)) refuse("ReturnBelowMinimum");
  return { ok: true, estimateBps, isFirst, expectedEntryTotal: total, joinIndex: i.entry?.joinCount ?? 0, turbo };
}

/** The preview's verdict on a pot join: the estimate it will be checked against, or the program's refusal. */
export function checkPotJoin(input: PotJoinCheckInput): PotJoinCheck {
  try {
    return check(input);
  } catch (error) {
    if (isRefusal(error)) return { ok: false, refusal: error };
    throw error;
  }
}
