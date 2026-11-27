/**
 * Purpose: a world brought to each instruction section 13 budgets for Sprint 51's formats (QUESTION-FORMATS-SPEC 1.0.5), shared by
 *          ./questions-new-cu.test.ts and scripts/measure-cu.ts (Sprint 52 fix round, coordinator L6): F9's Clock crossing and its
 *          resolution, the ten-curve opening (F10 on ten house curves, in SOL and in USDC, on fixed addresses so the figure is the same in
 *          every run) and its resolution, F11's resolution over three prices, and the first join to a race of two and of four price
 *          subjects. Needs the SBF build.
 * Version: 0.1.0
 * Sprint:  52 (fix round)
 */
import { createKeyPairSignerFromPrivateKeyBytes, type Instruction } from "@solana/kit";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx } from "./questions-cake-flow";
import { clockAt, E0 } from "./questions-clock-kit";
import { installLive, openRaceOf } from "./questions-new-kit";
import { potJoinIx, recordAll } from "./questions-pot-flow";
import { addressBytes, ask, E8, openPot, PotFormat, potOpenIx, potWorld, readPot, ZERO } from "./questions-pot-kit";
import { opened as whenOpened } from "./questions-when-kit";
import { setFixture } from "./readers";
import { expectOk, fundedWallet, send, setTime, type World } from "./setup";

type Make = () => Promise<{ w: World; ix: Instruction }>;

/** A fixed address from a fixed seed: the ten curves and the operator never change, so the question's key, the pot, the Cake and the vault do not either, and the opening's bump searches (1,500 CU a try) are the same in every run. */
const fixed = async (n: number) => (await createKeyPairSignerFromPrivateKeyBytes(new Uint8Array(32).fill(n))).address;
export const FORMATS = (1 << 2) | (1 << PotFormat.Race) | (1 << PotFormat.HowMany);

/** F10 on ten house curves, four count ranges, in SOL or USDC. */
export async function tenCurves(usdc: boolean) {
  const w = await potWorld({ formats: FORMATS });
  const list = await Promise.all(Array.from({ length: 10 }, (_, i) => fixed(i + 1)));
  list.sort((a, b) => Buffer.compare(addressBytes(a), addressBytes(b)));
  for (const c of list) setFixture(w.client, "dbc-pool-stage0", { at: c });
  const operator = await fixed(100);
  const a = ask(w, {
    curves: list,
    usdc,
    operators: [operator, ZERO],
    format: PotFormat.HowMany,
    answerCount: 4,
    values: [1n, 4n, 8n],
  });
  return { w, a, list };
}

/** The ten curves graduated inside the question, the Cake resolvable. */
export async function tenGraduated() {
  const { w, a, list } = await tenCurves(false);
  const at = await openPot(w, a, "house", { extra: list });
  expectOk(at.sent);
  for (const c of list)
    setFixture(w.client, "dbc-pool-stage0", {
      at: c,
      mutate: (_: Uint8Array, v: DataView) => {
        v.setUint8(308, 1);
        v.setBigUint64(344, (readPot(w, at.pot).opens_at as bigint) + 600n, true);
      },
    });
  setTime(w.client, (readPot(w, at.pot).opens_at as bigint) + 700n);
  expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 2, 0b11_1111_1111, list)]));
  return { w, at };
}

const HUNDRED = [100n * E8, 100n * E8, 100n * E8];

export const NEW_CU: Record<string, Make> = {
  "F9 cake_record what 4 (a slot's Clock crossing)": async () => {
    const o = await whenOpened();
    expectOk(o.at.sent);
    clockAt(o.w, { slot: o.slot + 5n, epoch: E0, unix: o.t + 30_000n, start: o.s0 });
    return { w: o.w, ix: cakeRecordIx(o.at.cake, o.at.pot, 4, 0b1, [], 0n) };
  },
  "F9 cake_resolve (the crossing is recorded)": async () => {
    const o = await whenOpened();
    expectOk(o.at.sent);
    clockAt(o.w, { slot: o.slot + 5n, epoch: E0, unix: o.t + 30_000n, start: o.s0 });
    expectOk(await send(o.w, [cakeRecordIx(o.at.cake, o.at.pot, 4, 0b1, [], 0n)]));
    return { w: o.w, ix: cakeResolveIx(o.at.cake, o.at.pot) };
  },
  "F10 pot_open (ten house curves, SOL)": async () => {
    const { w, a, list } = await tenCurves(false);
    return { w, ix: await potOpenIx(w, a, "house", { extra: list }) };
  },
  "F10 pot_open (ten house curves, USDC)": async () => {
    const { w, a, list } = await tenCurves(true);
    return { w, ix: await potOpenIx(w, a, "house", { extra: list }) };
  },
  "F10 cake_resolve (ten curves)": async () => {
    const { w, at } = await tenGraduated();
    return { w, ix: cakeResolveIx(at.cake, at.pot) };
  },
  "F11 cake_resolve (a ranking of three prices)": async () => {
    const w = await potWorld({ formats: (1 << 2) | (1 << PotFormat.Ranking) });
    const at = await openPot(w, ask(w, { format: PotFormat.Ranking, answerCount: 6 }), "paid");
    expectOk(at.sent);
    expectOk((await recordAll(w, at, 0, HUNDRED)).sent);
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, at, 1, [110n * E8, 130n * E8, 120n * E8])).sent);
    return { w, ix: cakeResolveIx(at.cake, at.pot) };
  },
  "race pot_join (two price subjects, the first join)": async () => {
    const { w, at, live } = await openRaceOf(["BTC", "SOL"]);
    await installLive(w, ["BTC", "SOL"]);
    return { w, ix: await potJoinIx(w, await fundedWallet(w, 1_000n), at, 1, P.SOL, { live }) };
  },
  "race pot_join (four price subjects, the first join)": async () => {
    const feeds = ["WBTC", "BTC", "SOL", "ETH"] as const;
    const { w, at, live } = await openRaceOf([...feeds]);
    await installLive(w, [...feeds]);
    return { w, ix: await potJoinIx(w, await fundedWallet(w, 1_000n), at, 1, P.SOL, { live }) };
  },
};
