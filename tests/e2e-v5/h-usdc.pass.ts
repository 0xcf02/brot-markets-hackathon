/**
 * Purpose: USDC with the V1 switches on (flows document §4.1; Sprint 36 lane s36b; red team items RT-2, RT-3, RT-6, RT-8):
 *          a USDC Loaf opened through the box, entries in USDC (one baker on both sides), a USDC join sent through the
 *          relay while the USDC switch is off, then, before the payouts, the winner's USDC account frozen (its payout
 *          goes to its escrow), the two-sided baker's and a loser's accounts closed; the keeper settles; the winner,
 *          thawed, releases its escrow on the page; the two-sided baker opens its account on the page; each wallet's
 *          units against what the SDK said it was owed. Skipped with the switches off.
 *          Since 2026-11-11 RT-3 fails unless My entries shows the closed campaign's row and total in USDC (F1c).
 * Version: 0.1.1 (RT-3 asserted; 0.1.0, lane s36b)
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { expect, test } from "@playwright/test";
import type { Address } from "@solana/kit";
import {
  configAddress,
  decodeEntry,
  decodeGlobalConfig,
  entryAddress,
  entryOwed,
  escrowAddress,
  Side,
  Status,
} from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { PORTS, RELAY_URL } from "../../scripts/e2e-v5/ports";
import { account, connect as rpcAt, expectOk, send } from "../../scripts/validator/rpc";
import { act, addr, keeperMode, on, record, remember, rpc, signer, state, step, travel, world } from "./kit";
import { money, readCampaign } from "./money";
import { openBurn } from "./open-flow";
import { shoot } from "./shoot";
import { finalize, waitFor } from "./team";
import { connect, openAs } from "./ui";
import { closeAta, fund, setState, USD, usdcOf } from "./usdc";

const J = "4.1 USDC";
test.skip(!on, "the V1 switches are off in this run");

const joinUsdc = async (
  who: string,
  campaign: string,
  mint: string,
  side: Side,
  amount: bigint,
  index = 0,
  via = rpc,
  expected = 0n,
) => {
  const ix = await B.buildJoinCampaign({
    ...{ baker: await signer(who), campaign: campaign as Address, metricAccount: mint as Address, side, amount },
    ...{ minReturnBps: 0, expectedEntryTotal: expected, joinIndex: index, maxTurboLamports: 0n },
    usdc: { mint: world.usdcMint as Address },
  });
  return send(via, await signer(who), [ix]);
};
const setUsdcSwitch = async (enabled: boolean) => {
  const config = decodeGlobalConfig((await account(rpc, await configAddress()))!);
  const featuresEnabled = enabled ? config.switches.featuresEnabled | 256 : config.switches.featuresEnabled & ~256;
  const ix = await B.buildSetSwitches({
    admin: await signer("admin"),
    switches: { ...config.switches, featuresEnabled },
  });
  expectOk(await act("admin", [ix]), "set_switches");
};

test("a USDC campaign from the box to the escrow", async ({ page }) => {
  test.setTimeout(1_200_000);
  await keeperMode("resolve");
  for (const [who, amount] of [
    ["creator", 20_000n],
    ["usdc-baker", 100n],
    ["baker-no", 100n],
    ["baker-turbo", 100n],
    ["cocreator", 100n],
  ] as const)
    await fund(who, amount * USD);
  const opened = await step(J, "a USDC Loaf through the box", async () => {
    const before = await usdcOf("creator");
    const o = await openBurn(page, J, "creator", "Loaf", { usdc: true, label: "USDC Loaf" });
    remember("usdcLoaf", o);
    const c = (await readCampaign(o.address))!;
    money({
      campaign: o.address,
      what: "USDC Loaf: the creator's units debit = the stored charge",
      want: c.openingPaidLamports,
      got: before - (await usdcOf("creator")),
    });
    return `#${o.id}, ${c.openingPaidLamports} units`;
  });
  if (!opened) return;
  const c = state().usdcLoaf;
  await step(J, "usdc-baker YES 10 USDC through the entry panel", async () => {
    await openAs(page, "usdc-baker", J, `/c/${c.id}`);
    await connect(page);
    await page.getByRole("button", { name: /^YES/ }).first().click({ force: true });
    await page
      .getByLabel(/Your entry/)
      .first()
      .fill("10");
    await shoot(page, J, "USDC entry panel", { resize: false });
    await page.getByRole("button", { name: "Review entry" }).first().click({ force: true });
    await shoot(page, J, "USDC entry review", { resize: false });
    await page.getByRole("button", { name: /^Sign/ }).last().click({ force: true });
    await expect(page.getByText(/You're in|Sent by your wallet/).first()).toBeVisible({ timeout: 60_000 });
    return `${await usdcOf("usdc-baker")} units left`;
  });
  await step(J, "baker-no NO 20 USDC and baker-turbo on both sides (SDK)", async () => {
    expectOk(await joinUsdc("baker-no", c.address, c.mint, Side.No, 20n * USD), "baker-no");
    expectOk(await joinUsdc("baker-turbo", c.address, c.mint, Side.Yes, 5n * USD), "baker-turbo YES");
    expectOk(await joinUsdc("baker-turbo", c.address, c.mint, Side.No, 5n * USD, 1, rpc, 5n * USD), "baker-turbo NO");
  });
  await step("RT-6", "a USDC join through the relay while the USDC switch is off", async () => {
    await setUsdcSwitch(false);
    const sent = await joinUsdc("cocreator", c.address, c.mint, Side.No, 5n * USD, 0, rpcAt(RELAY_URL));
    await setUsdcSwitch(true);
    return sent.ok
      ? "accepted: a join into an open USDC campaign lands with USDC off (spec §5.13 line 669)"
      : `refused: ${sent.error}`;
  });
  const campaign = (await readCampaign(c.address))!;
  await travel(campaign.deadlineAt + 120n);
  await step(J, "past the deadline the keeper resolves it NO", () => waitFor(c.address, [Status.InReview]));
  await setState("baker-no", 2);
  await closeAta("baker-turbo");
  await closeAta("usdc-baker");
  await travel((await readCampaign(c.address))!.reviewEndsAt + 10n);
  await finalize(c.address);
  const owed = new Map<string, bigint>();
  for (const who of ["usdc-baker", "baker-no", "baker-turbo", "cocreator"]) {
    const e = await account(rpc, await entryAddress(c.address as Address, addr(who) as Address));
    if (e) owed.set(who, entryOwed((await readCampaign(c.address))!, decodeEntry(e)).amount);
  }
  remember("usdcOwed", Object.fromEntries([...owed].map(([k, v]) => [k, String(v)])));
  const before = new Map(await Promise.all([...owed.keys()].map(async (k) => [k, await usdcOf(k)] as const)));
  await keeperMode("settle");
  await new Promise((done) => setTimeout(done, 60_000));
  await step("RT-2", "a two-sided baker whose USDC account is closed: the campaign waits", async () => {
    const still = await readCampaign(c.address);
    const health = await (await fetch(`http://127.0.0.1:${PORTS.keeper}/healthz`)).text();
    return `campaign ${still ? `open (${Status[still.status]})` : "closed"} after 60 s of settle cycles; keeper health alerts: ${/alert/i.test(health) ? health.slice(0, 200) : "none named"}`;
  });
  await step("RT-8", "a losing baker with no USDC account: what its campaign page says", async () => {
    await openAs(page, "usdc-baker", "RT-8", `/c/${c.id}`);
    await connect(page);
    await page.waitForTimeout(4_000);
    await shoot(page, "RT-8", "loser without a USDC account");
    return /payout of this campaign is held for you/i.test(await page.locator("main").innerText())
      ? "says a payout is held (it is owed nothing)"
      : "says no payout is held";
  });
  await step(J, "the frozen winner's payout is in its escrow; thawed, it releases it on the page", async () => {
    const escrow = await escrowAddress(c.address as Address, addr("baker-no") as Address, world.usdcMint as Address);
    const held = (await account(rpc, escrow)) !== null;
    await setState("baker-no", 1);
    await openAs(page, "baker-no", J, `/c/${c.id}`);
    await connect(page);
    await page.waitForTimeout(4_000);
    await shoot(page, J, "held for you (escrow)");
    const release = page.getByRole("button", { name: "Release to my USDC account" });
    if (await release.isVisible().catch(() => false)) {
      await release.click({ force: true });
      await page
        .getByRole("button", { name: "Sign with the wallet" })
        .click({ force: true })
        .catch(() => undefined);
      await page.waitForTimeout(8_000);
    }
    return `escrow ${held ? "held the payout" : "was not used"}; now ${(await account(rpc, escrow)) ? "open" : "closed"}`;
  });
  await step(J, "the two-sided baker opens its USDC account on the page; the keeper pays", async () => {
    await openAs(page, "baker-turbo", J, `/c/${c.id}`);
    await connect(page);
    await page.waitForTimeout(4_000);
    await shoot(page, J, "open your USDC account");
    await page.getByRole("button", { name: "Open my USDC account" }).click({ force: true });
    await page
      .getByRole("button", { name: "Sign with the wallet" })
      .click({ force: true })
      .catch(() => undefined);
    return waitFor(c.address, [], 300_000, true);
  });
  for (const [who, want] of owed)
    money({
      campaign: c.address,
      what: `USDC: ${who} received its units`,
      want,
      got: (await usdcOf(who)) - (before.get(who) ?? 0n),
    });
  await step("RT-3", "My entries after the USDC campaign closed", async () => {
    await openAs(page, "baker-no", "RT-3", "/my-entries");
    await connect(page);
    await page.waitForTimeout(5_000);
    await shoot(page, "RT-3", "my entries after a USDC campaign");
    const t = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    // F1c (fixed 2026-11-11): the closed USDC campaign's row and its total in USDC, never as SOL.
    await expect(page.getByTestId("received-usdc")).toBeVisible({ timeout: 30_000 });
    if (!/You entered NO [\d.]+ USDC/.test(t)) throw new Error(`the row is not in USDC: ${t.slice(0, 220)}`);
    return `USDC shown: true; text: ${t.slice(0, 220)}`;
  });
  record(J, "journey ran", "works");
});
