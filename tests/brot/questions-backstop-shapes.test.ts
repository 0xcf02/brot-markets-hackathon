/**
 * Purpose: the 30-day backstop of the pot's finalize for every shape that exists after Sprint 51, each answer count from
 *          the least to the most (QUESTION-FORMATS-SPEC 1.0.5 section 7.2, I27; the delta red team's L1, carried from Sprint
 *          50): `finalize_rules.rs` reads all eight columns of the books and `pot_cap.rs` reads `max(answer_count, 1)`, so a
 *          pot of any shape, past the limit, tallied or not, must refund every baker to the unit and close. F4 and F5 (Sprint 50),
 *          F8, F9, F10 and F11 (Sprint 51). Needs the SBF build. Filter: `bun test tests/ -t "backstop shapes"`.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address, type KeyPairSigner } from "@solana/kit";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, proofsAt } from "./questions-cake-flow";
import { onGrid } from "./questions-cake-kit";
import { clockAt as clockTo, E0, S0 } from "./questions-clock-kit";
import { clockAt, installLive, raceAsk, resolveAtClose, touch, type Feed } from "./questions-new-kit";
import { joinPot, potConfirmIx } from "./questions-pot-flow";
import { FROM, TO } from "./questions-pot-contested";
import {
  addressBytes,
  ask,
  E8,
  FIXTURE,
  openPot,
  PotFormat,
  potWorld,
  readPot,
  ZERO,
  type PotAt,
} from "./questions-pot-kit";
import { resolvePot } from "./questions-pot-records";
import {
  collectFeeIx,
  entriesOf,
  gone,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
} from "./questions-pot-settle-kit";
import { setMainnetEpochSchedule } from "./readers";
import { setFixture } from "./readers";
import { balance, expectOk, fundedWallet, now, send, setTime, type Sent, type World } from "./setup";
import { readPotEntry } from "./questions-pot-kit";
import type { UsdcWorld } from "./usdc-support";

const BACKSTOP = 2_592_000n;
const DAY = 86_400n;
const FORMATS =
  (1 << 2) |
  (1 << PotFormat.Ranges) |
  (1 << PotFormat.Race) |
  (1 << PotFormat.When) |
  (1 << PotFormat.HowMany) |
  (1 << PotFormat.Ranking);

type Built = {
  w: UsdcWorld;
  at: PotAt;
  answers: number;
  join: (who: KeyPairSigner, answer: number, amount: bigint) => Promise<Sent>;
  resolve: () => Promise<void>;
};

const live = (w: World, feeds: readonly Feed[]) => installLive(w, feeds);

async function f4(): Promise<Built> {
  const w = await potWorld({ formats: FORMATS });
  const at = await openPot(w, ask(w));
  return {
    w,
    at,
    answers: 3,
    join: (b, a, n) => joinPot(w, b, at, a, n),
    resolve: async () => void (await resolvePot(w, at, FROM, TO)),
  };
}

async function f5(answers: number): Promise<Built> {
  const w = await potWorld({ formats: FORMATS });
  const bounds = Array.from({ length: answers - 1 }, (_, i) => BigInt(20 + 20 * i) * E8);
  const at = await openPot(
    w,
    ask(w, { feeds: ["SOL"], format: PotFormat.Ranges, answerCount: answers, values: bounds }),
    "paid",
    { extra: [P.SOL_USD_ACCOUNT] },
  );
  expectOk(at.sent);
  return {
    w,
    at,
    answers,
    join: (b, a, n) => joinPot(w, b, at, a, n),
    resolve: async () => {
      const deadline = readPot(w, at.pot).deadline_at as bigint;
      setTime(w.client, deadline + 30n);
      const proofs = await proofsAt(w, deadline, [[FIXTURE.SOL, 100n * E8]]);
      expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b1, proofs)]));
      expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    },
  };
}

async function f8(feeds: Feed[]): Promise<Built> {
  const w = await potWorld({ formats: FORMATS });
  const accounts = await live(w, feeds);
  const targets: Record<Feed, bigint> = { BTC: 100_000n * E8, SOL: 140n * E8, ETH: 2_000n * E8 };
  const at = await openPot(w, raceAsk(ask(w).deadlineAt, { feeds, targets: feeds.map((f) => targets[f]) }), "paid", {
    extra: accounts,
  });
  expectOk(at.sent);
  const opens = readPot(w, at.pot).opens_at as bigint;
  return {
    w,
    at,
    answers: feeds.length + 1,
    join: (b, a, n) => joinPot(w, b, at, a, n, { live: accounts }),
    resolve: async () => {
      clockAt(w, opens + 1_500n);
      expectOk(await touch(w, at, 1, "SOL", opens + 1_200n, 141n * E8));
      expectOk(await resolveAtClose(w, at));
    },
  };
}

async function f9(answers: number): Promise<Built> {
  const w = await potWorld({ formats: FORMATS, sources: 1 << 4 });
  setMainnetEpochSchedule(w.client);
  const t = now(w.client);
  const s0 = t - 40_000n;
  clockTo(w, { slot: S0, epoch: E0, unix: t, start: s0 });
  const bounds = Array.from({ length: answers - 2 }, (_, i) => t + 62_000n + 30_000n * BigInt(i));
  const slot = S0 + 300_000n;
  const a = ask(w, {
    clock: true,
    format: PotFormat.When,
    answerCount: answers,
    values: [...bounds, ...Array<bigint>(7 - bounds.length).fill(0n), slot],
    marks: [{ field: 0 }],
    deadlineAt: onGrid(t + 3n * DAY),
  });
  const at = await openPot(w, a);
  expectOk(at.sent);
  return {
    w,
    at,
    answers,
    join: (b, ans, n) => joinPot(w, b, at, ans, n),
    resolve: async () => {
      clockTo(w, { slot: slot + 3n, epoch: E0, unix: t + 100_000n, start: s0 });
      expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 4, 0b1, [], 0n)]));
      expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    },
  };
}

async function f10Prices(): Promise<Built> {
  const w = await potWorld({ formats: FORMATS });
  const at = await openPot(
    w,
    ask(w, { format: PotFormat.HowMany, answerCount: 4, values: [1n, 2n, 3n, 0n, 0n, 0n, 0n, 0n] }),
  );
  expectOk(at.sent);
  return {
    w,
    at,
    answers: 4,
    join: (b, a, n) => joinPot(w, b, at, a, n),
    resolve: async () =>
      void (await resolvePot(w, at, [100n * E8, 100n * E8, 100n * E8], [110n * E8, 120n * E8, 90n * E8])),
  };
}

/** F10 on ten house curves: up to eight count ranges (seven edges). */
async function f10Curves(answers: number): Promise<Built> {
  const w = await potWorld({ formats: FORMATS });
  const list = await Promise.all(Array.from({ length: 10 }, async () => (await generateKeyPairSigner()).address));
  list.sort((a, b) => Buffer.compare(addressBytes(a), addressBytes(b)));
  for (const c of list) setFixture(w.client, "dbc-pool-stage0", { at: c });
  const operator = (await generateKeyPairSigner()).address;
  const edges = Array.from({ length: answers - 1 }, (_, i) => BigInt(i + 1));
  const a = ask(w, {
    curves: list,
    operators: [operator, ZERO],
    format: PotFormat.HowMany,
    answerCount: answers,
    values: edges,
  });
  const at = await openPot(w, a, "house", { extra: list });
  expectOk(at.sent);
  return {
    w,
    at,
    answers,
    join: (b, ans, n) => joinPot(w, b, at, ans, n),
    resolve: async () => {
      setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + DAY + 1n);
      expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    },
  };
}

async function f11(): Promise<Built> {
  const w = await potWorld({ formats: FORMATS });
  const at = await openPot(w, ask(w, { format: PotFormat.Ranking, answerCount: 6 }));
  expectOk(at.sent);
  return {
    w,
    at,
    answers: 6,
    join: (b, a, n) => joinPot(w, b, at, a, n),
    resolve: async () =>
      void (await resolvePot(w, at, [100n * E8, 100n * E8, 100n * E8], [110n * E8, 130n * E8, 120n * E8])),
  };
}

/** Joins a baker on the first answer and one on the last, resolves, lets the review lapse, and refunds past the limit. */
async function refunded(b: Built, tallied: boolean) {
  const { w, at } = b;
  const bakers = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
  const before = bakers.map((x) => balance(w, x.address));
  expectOk(await b.join(bakers[0]!, 0, 1n * P.SOL));
  expectOk(await b.join(bakers[1]!, b.answers - 1, 2n * P.SOL));
  await b.resolve();
  expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  const finalAt = readPot(w, at.pot).final_at as bigint;
  const people = bakers.map((x) => x.address);
  const entries = await entriesOf(w, at, people);
  if (tallied) {
    for (const e of entries)
      expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, 0, Number(readPotEntry(w, e.entry).join_count))]));
  }
  setTime(w.client, finalAt + BACKSTOP);
  expectOk(await send(w, [await potFinalizeIx(at)]));
  const pot = readPot(w, at.pot);
  expect([pot.settle_mode, pot.backstop, pot.void_reason]).toEqual([3, 1, P.VoidReason.MissedWindow]);
  if (!tallied) {
    for (const e of entries)
      expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, 0, Number(readPotEntry(w, e.entry).join_count))]));
  }
  for (const e of entries) expectOk(await send(w, [await settleEntryIx(w, at, e.baker, e.answer)]));
  expectOk(await send(w, [await collectFeeIx(w, at)]));
  expectOk(await send(w, [await prizeIx(w, at, pot.creator)]));
  expectOk(await send(w, [await potCloseIx(w, at, pot.payer)]));
  expect(gone(w, at.pot)).toBe(true);
  expect(people.map((x) => balance(w, x))).toEqual(before);
}

const SHAPES: [string, () => Promise<Built>][] = [
  ["F4, 3 answers", f4],
  ["F5, 3 answers", () => f5(3)],
  ["F5, 8 answers", () => f5(8)],
  ["F8, 3 answers (two subjects and none)", () => f8(["BTC", "SOL"])],
  ["F8, 4 answers (three subjects and none)", () => f8(["BTC", "SOL", "ETH"])],
  ["F9, 3 answers", () => f9(3)],
  ["F9, 8 answers", () => f9(8)],
  ["F10 on prices, 4 answers", f10Prices],
  ["F10 on curves, 3 answers", () => f10Curves(3)],
  ["F10 on curves, 8 answers", () => f10Curves(8)],
  ["F11, 6 answers", f11],
];

describe("backstop shapes", () => {
  for (const [name, build] of SHAPES) {
    for (const tallied of [false, true]) {
      test(`${name}, ${tallied ? "tallied" : "untallied"}: refunded to the unit one second past the limit, and the pot closes`, async () => {
        await refunded(await build(), tallied);
      });
    }
  }
});
