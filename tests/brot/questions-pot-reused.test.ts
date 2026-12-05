/**
 * Purpose: the checks a pot's handlers reuse from today's paths, each failing alone at a pot (QUESTION-FORMATS-SPEC
 *          1.0.5 sections 5.1 and 12; Sprint 49's fix round, coordinator M6): the five switches (credits, HOUSE, USDC,
 *          VOUCHER, SPONSOR) as `FeatureDisabled`, an expired credit and an expired voucher, a question that is
 *          `MarketClosedAtBirth` or `WindowOutOfRange` at the opening, a team key that opens a house pot with no other
 *          key to judge it (`NotHouseOpener`), and `pot_reread` sent through another program (`RereadNotTopLevel`).
 *          Needs the SBF build. Filter: `bun test tests/ -t "pot reused checks"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review; the fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address, Instruction } from "@solana/kit";
import { buildSetTeam } from "@brot/sdk/tx";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { grant } from "./free-openings";
import * as I from "./instructions";
import * as P from "./program";
import { later } from "./questions-cake-flow";
import { KIND_BIT } from "./questions-cake-kit";
import { potAddPrizeIx, potContestIx, potRereadIx, potVoucherJoinIx, resolvePot } from "./questions-pot-flow";
import { ask, E8, openPot, potOpenIx, potWorld, readPot } from "./questions-pot-kit";
import { anyAddress } from "./resolve-support";
import { expectError, expectOk, fundedWallet, now, send, setTime, type World } from "./setup";
import { V1_ON, type UsdcWorld } from "./usdc-support";
import { load, readVoucher } from "./vouchers";

const FEATURE = { sponsor: 1, voucher: 8, credits: 16, house: 32, usdc: 256 } as const;

/** The world's switches with `bit` of the features off, the kinds as the Cake's world sets them. */
async function without(w: UsdcWorld, bit: number) {
  const switches = { kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | KIND_BIT, features_enabled: V1_ON & ~bit };
  expectOk(await send(w, [await I.setSwitchesIx(w.admin, switches)]));
}

describe("pot reused checks", () => {
  test("each switch a pot path reads, off, is FeatureDisabled: credits, HOUSE, USDC, VOUCHER and SPONSOR", async () => {
    const credits = await potWorld();
    await without(credits, FEATURE.credits);
    expectError((await openPot(credits, ask(credits), "credit")).sent, "FeatureDisabled");
    expectOk((await openPot(credits, ask(credits))).sent);

    const house = await potWorld();
    await without(house, FEATURE.house);
    expectError((await openPot(house, ask(house), "house")).sent, "FeatureDisabled");

    const usdc = await potWorld();
    await without(usdc, FEATURE.usdc);
    expectError((await openPot(usdc, ask(usdc, { usdc: true }))).sent, "FeatureDisabled");
    expectOk((await openPot(usdc, ask(usdc))).sent);

    const voucher = await potWorld();
    const o = await openPot(voucher, ask(voucher));
    expectOk(o.sent);
    const baker = await fundedWallet(voucher);
    expectOk(await load(voucher, voucher.voucherAuthority, baker.address, P.SOL));
    await without(voucher, FEATURE.voucher);
    expectError(
      await send(voucher, [await potVoucherJoinIx(voucher, baker, o, 1, voucher.voucherAuthority.address)]),
      "FeatureDisabled",
    );

    const sponsor = await potWorld();
    const p = await openPot(sponsor, ask(sponsor));
    expectOk(p.sent);
    await without(sponsor, FEATURE.sponsor);
    expectError(
      await send(sponsor, [await potAddPrizeIx(sponsor, await fundedWallet(sponsor, 1_000n), p, 500n)]),
      "FeatureDisabled",
    );
  });

  test("a credit past its expiry is CreditsExpired, an unexpired one opens", async () => {
    const w = await potWorld();
    const expiresAt = now(w.client) + 100n;
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 2, expiresAt, expectedRevision: 1 }));
    setTime(w.client, expiresAt);
    const a = ask(w);
    expectOk((await openPot(w, a, "credit")).sent);
    setTime(w.client, expiresAt + 1n);
    expectError((await openPot(w, ask(w, { orderDesc: 1 }), "credit")).sent, "CreditsExpired");
  });

  test("a voucher past its expiry is VoucherExpired", async () => {
    const w = await potWorld();
    const limits = {
      ...DEFAULT_LIMITS,
      house_kinds: DEFAULT_LIMITS.house_kinds | KIND_BIT,
      voucher_validity_secs: 86_400,
    };
    expectOk(await send(w, [await I.setLimitsIx(w.admin, limits)]));
    const o = await openPot(w, ask(w));
    expectOk(o.sent);
    const baker = await fundedWallet(w);
    expectOk(await load(w, w.voucherAuthority, baker.address, P.SOL));
    const expires = (await readVoucher(w, baker.address))!.expires_at as bigint;
    setTime(w.client, expires);
    expectError(await send(w, [await potVoucherJoinIx(w, baker, o, 1, w.voucherAuthority.address)]), "VoucherExpired");
  });

  test("gold against a Saturday deadline is MarketClosedAtBirth; an entry period under the minimum is WindowOutOfRange", async () => {
    const w = await potWorld();
    // The next Saturday noon UTC after now (1970-01-01 was a Thursday: day + 3 is 0 on a Monday).
    const day = now(w.client) / 86_400n;
    const saturday = (day + ((5n - ((day + 3n) % 7n) + 7n) % 7n) + 7n) * 86_400n + 43_200n;
    // XAU, BTC and SOL in ascending feed-id order: three subjects of this build's pair.
    expectError(
      (await openPot(w, ask(w, { feeds: ["XAU", "BTC", "SOL"], deadlineAt: saturday }))).sent,
      "MarketClosedAtBirth",
    );
    // A deadline on the grid and the clock 1,000 s before it: entries close 255 s before it, 765 s of entry period.
    const grid = 300n * ((now(w.client) + 2_000n) / 300n);
    later(w, grid - 1_000n - now(w.client));
    expectError((await openPot(w, ask(w, { deadlineAt: grid }))).sent, "WindowOutOfRange");
  });

  test("a team key opens a house pot only with another team key left to judge it (NotHouseOpener)", async () => {
    const w = await potWorld();
    expectOk(await send(w, [await buildSetTeam({ cluster: "devnet", admin: w.admin, team: [w.team.address] })]));
    expectError((await openPot(w, ask(w), "house", { opener: w.team })).sent, "NotHouseOpener");
    // The named house opener judges nothing, so it needs none.
    expectOk((await openPot(w, ask(w), "house")).sent);
  });

  test("pot_reread sent through another program is RereadNotTopLevel, and nothing is written", async () => {
    const w = await potWorld();
    const o = await openPot(w, ask(w));
    expectOk(o.sent);
    const [from, to] = [
      [60_000n * E8, 100n * E8, 3_000n * E8],
      [63_000n * E8, 110n * E8, 2_940n * E8],
    ];
    const proofs = await resolvePot(w, o, from, to);
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 1)]));
    setTime(w.client, (readPot(w, o.pot).contest_stage_ends_at as bigint) + 1n);
    const before = JSON.stringify(readPot(w, o.pot), (_, v) => (typeof v === "bigint" ? v.toString() : v));
    // The proxy forwards at most eight accounts: a page of no proof, which the top-level check meets first.
    expectError(await send(w, [await forwarded(w, await potRereadIx(o, []))]), "RereadNotTopLevel");
    const [b0, b1, b2, m0, m1, m2] = proofs as Address[];
    const direct = await potRereadIx(o, [b0!, m0!, b1!, m1!, b2!, m2!]);
    expect(JSON.stringify(readPot(w, o.pot), (_, v) => (typeof v === "bigint" ? v.toString() : v))).toBe(before);
    expectOk(await send(w, [direct]));
  });
});

/** `ix` forwarded by the test-only CPI proxy (tests/programs/cpi-proxy). */
async function forwarded(w: World, instruction: Instruction): Promise<Instruction> {
  const proxy = await anyAddress();
  w.client.svm.addProgramFromFile(proxy, P.CPI_PROXY_SO);
  const target = { address: P.PROGRAM_ID, role: 0 };
  return {
    programAddress: proxy,
    accounts: [target, ...(instruction.accounts ?? [])],
    data: instruction.data,
  } as Instruction;
}
