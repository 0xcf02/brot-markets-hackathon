/**
 * Purpose: the figures section 13's budgets for Sprint 51 stand on (fix round, item 5: measure, change no line, decide nothing),
 *          printed as tables and asserting nothing: the race join at two, three and four subjects, in SOL and USDC, the first
 *          and a later join, the least beside the greatest of `BROT_CU_RUNS` runs (24 by default) and the transaction's bytes; the
 *          cost by feed (each feed the devnet build lists, in a race of two, with the bump search's tries); the worst four-subject
 *          join; the `pot_open` on the paid path with the most price subjects this build names (nine: ten distinct recordable feeds do not exist on devnet), in SOL and USDC; `cake_resolve` on nine price
 *          subjects; and one `pot_reread` page of a race. Skipped unless `BROT_BUDGET_TABLES=1`; lines start with `BUDGET`.
 *          Needs the SBF build. Filter: `BROT_BUDGET_TABLES=1 bun test tests/brot/questions-budget-tables.test.ts`.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import { getProgramDerivedAddress } from "@solana/kit";
import { describe, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { FEEDS } from "./questions-cake-kit";
import { clockAt, type Feed, installLive, openRaceOf, resolveAtClose, touch } from "./questions-new-kit";
import { potContestIx, potJoinIx, potRereadIx } from "./questions-pot-flow";
import { ask, E8, FIXTURE, openPot, PotFormat, potOpenIx, potWorld, readPot } from "./questions-pot-kit";
import { expectOk, fundedWallet, send, setTime } from "./setup";
import { size } from "./tx-size-kit";
import { USD, usdcBaker } from "./usdc-support";

const RUNS = Number(process.env.BROT_CU_RUNS ?? 24);
const run = process.env.BROT_BUDGET_TABLES === "1" ? test : test.skip;
/** The nine feeds the devnet build lets a Cake name (`feeds/index.rs` RECORDABLE): BONK and WIF are on its list and refused. */
const ALL = (Object.keys(FEEDS) as Feed[]).filter((f) => f !== "BONK" && f !== "WIF");
const ascending = (fs: readonly Feed[]) => [...fs].sort((a, b) => (FEEDS[a].id < FEEDS[b].id ? -1 : 1));
const span = (xs: number[]) => `${Math.min(...xs)} / ${Math.max(...xs)}`;
const out = (...cells: (string | number)[]) => console.log(`BUDGET | ${cells.join(" | ")}`);

/** The bump search's tries for a feed's sponsored account (`sponsored_account`: 256 minus the bump). */
async function tries(feed: Feed) {
  const id = Uint8Array.from(Buffer.from(FEEDS[feed].id, "hex"));
  const [, bump] = await getProgramDerivedAddress({
    programAddress: P.PYTH_PUSH_ORACLE_ID,
    seeds: [new Uint8Array([0, 0]), id],
  });
  return 256 - bump;
}

/** Joins of a race on `feeds`: the first and a later one by one baker, `RUNS` worlds. */
async function joins(feeds: readonly Feed[], usdc: boolean) {
  const first: number[] = [];
  const later: number[] = [];
  let bytes = 0;
  for (let i = 0; i < RUNS; i++) {
    const r = await openRaceOf(feeds, { usdc });
    expectOk(r.at.sent);
    await installLive(r.w, feeds);
    const baker = usdc ? await usdcBaker(r.w) : await fundedWallet(r.w, 1_000n);
    const stake = usdc ? 10n * USD : P.SOL;
    const ix = await potJoinIx(r.w, baker, r.at, 1, stake, { live: r.live });
    bytes = await size([ix], baker);
    const one = await send(r.w, [ix]);
    const two = await send(r.w, [await potJoinIx(r.w, baker, r.at, 1, stake, { live: r.live })]);
    if (!one.ok || !two.ok) throw new Error(`a race join was refused: ${one.ok ? two.ok || two.error : one.error}`);
    first.push(Number(one.computeUnits));
    later.push(Number(two.computeUnits));
  }
  return { first, later, bytes };
}

/** F10 on nine price subjects (baselines and measures take no price account at the opening). */
async function tenPrices(usdc: boolean) {
  const w = await potWorld({ formats: (1 << 2) | (1 << PotFormat.HowMany) });
  const a = ask(w, {
    feeds: ascending(ALL),
    usdc,
    format: PotFormat.HowMany,
    answerCount: 4,
    values: [1n, 4n, 8n, 0n, 0n, 0n, 0n, 0n],
  });
  return { w, a };
}

describe("budget tables", () => {
  for (const usdc of [false, true]) {
    for (const [n, feeds] of [
      [2, ["BTC", "SOL"]],
      [3, ["BTC", "SOL", "ETH"]],
      [4, ["WBTC", "BTC", "SOL", "ETH"]],
    ] as [number, Feed[]][]) {
      run(
        `race join, ${n} subjects, ${usdc ? "USDC" : "SOL"}`,
        async () => {
          const m = await joins(feeds, usdc);
          out(
            "race join",
            `${n} subjects`,
            usdc ? "USDC" : "SOL",
            `first ${span(m.first)}`,
            `later ${span(m.later)}`,
            `${m.bytes} bytes`,
          );
        },
        900_000,
      );
    }
  }

  run(
    "cost by feed: a race of the feed and a partner, SOL, the first join",
    async () => {
      for (const feed of ALL) {
        const pair = ascending([feed, feed === "SOL" ? "BTC" : "SOL"]);
        const m = await joins(pair, false);
        out(
          "by feed",
          feed,
          `${await tries(feed)} tries`,
          `partner ${pair.find((f) => f !== feed)}`,
          `first ${span(m.first)}`,
        );
      }
    },
    900_000,
  );

  run(
    "the worst four-subject join: the four feeds the build lists with the most tries",
    async () => {
      const withTries = await Promise.all(ALL.map(async (f) => [f, await tries(f)] as const));
      const worst = ascending(
        withTries
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4)
          .map(([f]) => f),
      );
      for (const usdc of [false, true]) {
        const m = await joins(worst, usdc);
        out(
          "worst four",
          worst.join(" "),
          usdc ? "USDC" : "SOL",
          `first ${span(m.first)}`,
          `later ${span(m.later)}`,
          `${m.bytes} bytes`,
        );
      }
    },
    900_000,
  );

  for (const usdc of [false, true]) {
    run(
      `pot_open on nine price subjects, paid, ${usdc ? "USDC" : "SOL"}`,
      async () => {
        const cu: number[] = [];
        let bytes = 0;
        for (let i = 0; i < RUNS; i++) {
          const { w, a } = await tenPrices(usdc);
          const ix = await potOpenIx(w, a, "paid");
          bytes = await size([ix], w.creator);
          const sent = await send(w, [ix]);
          if (!sent.ok) throw new Error(sent.error);
          cu.push(Number(sent.computeUnits));
        }
        out("pot_open nine prices paid", usdc ? "USDC" : "SOL", `${span(cu)} CU`, `${bytes} bytes`);
      },
      600_000,
    );
  }

  run(
    "cake_resolve on nine price subjects",
    async () => {
      const cu: number[] = [];
      for (let i = 0; i < RUNS; i++) {
        const { w, a } = await tenPrices(false);
        const at = await openPot(w, a, "paid");
        expectOk(at.sent);
        const feeds = ascending(ALL);
        const price = (f: Feed) => [FIXTURE[f], 100n * E8] as [string, bigint];
        const pot = readPot(w, at.pot);
        const base = await proofsAt(w, minuteOf(pot.opens_at as bigint), feeds.map(price));
        expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 0, 0x1ff, base)]));
        setTime(w.client, (pot.deadline_at as bigint) + 30n);
        const measure = await proofsAt(w, pot.deadline_at as bigint, feeds.map(price));
        expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0x1ff, measure)]));
        const sent = await send(w, [cakeResolveIx(at.cake, at.pot)]);
        if (!sent.ok) throw new Error(sent.error);
        cu.push(Number(sent.computeUnits));
      }
      out("cake_resolve nine prices", `${span(cu)} CU`);
    },
    600_000,
  );

  run(
    "pot_reread: one page of a race of four touched subjects",
    async () => {
      const cu: number[] = [];
      for (let i = 0; i < Math.min(RUNS, 8); i++) {
        const feeds: Feed[] = ["WBTC", "BTC", "SOL", "ETH"];
        const r = await openRaceOf(feeds, {});
        expectOk(r.at.sent);
        const { w, at, opens } = r;
        // Touches at 1,200 s, 1,140 s ... : each earlier than the one before, so the book takes all four.
        const minutes = feeds.map((_, k) => opens + 1_200n - 60n * BigInt(k));
        clockAt(w, minutes[0]! + 60n);
        for (const [k, f] of feeds.entries()) expectOk(await touch(w, at, k, f, minutes[k]!, 10_000_000n * E8));
        expectOk(await resolveAtClose(w, at));
        expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
        const proofs = [];
        for (const [k, f] of feeds.entries())
          proofs.push(...(await proofsAt(w, minutes[k]!, [[FIXTURE[f], 10_000_000n * E8]])));
        setTime(w.client, readPot(w, at.pot).contest_stage_ends_at as bigint);
        const sent = await send(w, [await potRereadIx(at, proofs)]);
        if (!sent.ok) throw new Error(sent.error);
        cu.push(Number(sent.computeUnits));
      }
      out("pot_reread race page, four touches", `${span(cu)} CU`);
    },
    600_000,
  );
});
