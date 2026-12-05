/**
 * Purpose: the regression proof's synthetic layer (QUESTION-FORMATS-SPEC 1.0.2 section 15; Sprint 45's fix round,
 *          coordinator M-1, red team M-3): campaigns opened, joined and partly driven by the deployed ELF (the captured
 *          ProgramData's), with the kit's own helpers in a recorded world (./setup-program.ts); that world's every
 *          touched account then copied into a world running this tree's build, and both driven through the same steps
 *          and compared (`regression-v5-kit.ts`). Here: the fork, and each resolution of a BTC/USD kind 0 or 8 campaign
 *          applied to both worlds alike.
 * Version: 0.1.0
 * Sprint:  45 (the fix round)
 */
import { readFileSync } from "node:fs";

import { createClient, generateKeyPairSigner, lamports, type Address } from "@solana/kit";
import { litesvm } from "@solana/kit-plugin-litesvm";
import { generatedSigner } from "@solana/kit-plugin-signer";

import { ReaderKind } from "@brot/sdk/read";
import { buildResolveCampaign } from "@brot/sdk/tx";

import { BTC_PRICE } from "./flows";
import * as P from "./program";
import { capture, deployedElf } from "./regression-v5-capture";
import { readCampaign } from "./regression-v5-finish";
import { both, clockAt, now, stepOk, type Pair } from "./regression-v5-kit";
import { setPriceAccount, type Client } from "./setup";
import { withProgram } from "./setup-program";

/** The deployed ELF, the one the capture holds. */
export const deployed = () => deployedElf(capture());

/** Runs `make` with every world it creates on the deployed ELF, recording what those worlds touch. */
export async function onDeployed<T>(make: () => Promise<T>): Promise<{ value: T; touched: Set<string> }> {
  const touched = new Set<string>();
  const value = await withProgram(deployed(), touched, make);
  return { value, touched };
}

/** The pair: `world` (the deployed ELF) and a new world running this tree's build at the same slot and time, holding
 * a copy of every account `world` touched. The program itself, any executable, a sysvar and each payer stay out. */
export async function fork(world: { client: Client }, touched: Set<string>): Promise<Pair> {
  const client = await createClient().use(generatedSigner()).use(litesvm());
  client.svm.addProgram(P.PROGRAM_ID, new Uint8Array(readFileSync(P.PROGRAM_SO)));
  const clock = world.client.svm.getClock();
  client.svm.warpToSlot(clock.slot);
  client.svm.setClock(clock);
  client.svm.airdrop(client.payer.address, lamports(1_000n * P.SOL));
  const tracked = new Set<string>();
  for (const address of touched) {
    if (address === world.client.payer.address || address === P.PROGRAM_ID || address.startsWith("Sysvar")) continue;
    const account = world.client.svm.getAccount(address as Address);
    if (account.exists && account.executable) continue;
    if (account.exists) client.svm.setAccount({ ...account, address: address as Address });
    tracked.add(address);
  }
  return { deployed: { client: world.client, name: "deployed" }, built: { client, name: "built" }, tracked };
}

/** The YES price of a default kind 0 campaign: its 110% target crossed by 1%, with no band. */
const TOUCH = (BTC_PRICE * 11n * 101n) / (10n * 100n);
const GRACE = 86_400n;

/** BTC/USD's sponsored account in both worlds at `price`, published at `publishTime`, posted now. */
const btcAt = (p: Pair, price: bigint, publishTime: bigint) =>
  both(p, (client) =>
    setPriceAccount(client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", {
      price,
      conf: 0n,
      publishTime,
      postedSlot: client.svm.getClock().slot,
    }),
  );

export type How = "yes" | "no" | "stale";

/** Resolves a BTC/USD campaign of kind 0 (default target) or 8 (target at the price) in both worlds as `how` says. */
export async function resolveBoth(p: Pair, campaign: Address, how: How) {
  const k = readCampaign(p, campaign);
  const deadline = k.deadlineAt;
  const metricAccount = P.BTC_USD_ACCOUNT;
  if (k.kind === ReaderKind.PriceTouch) {
    if (how === "yes") {
      clockAt(p, now(p) + 60n);
      btcAt(p, TOUCH, now(p) - 5n);
    } else {
      clockAt(p, deadline + 61n);
      btcAt(p, BTC_PRICE, how === "no" ? deadline + 30n : deadline - 601n);
    }
    return stepOk(p, `resolve_campaign (${how})`, buildResolveCampaign({ campaign, metricAccount }));
  }
  if (k.kind !== ReaderKind.PriceAtClose) throw new Error(`kind ${k.kind}: no synthetic resolution`);
  if (how === "stale") {
    clockAt(p, deadline + GRACE + 1n);
    const ix = buildResolveCampaign({ campaign, metricAccount, proofAccount: P.PROGRAM_ID as Address });
    return stepOk(p, "resolve_campaign (stale)", ix);
  }
  // The first update at or after the deadline, at the target (YES, the target counting) or one unit below (NO).
  const proof = (await generateKeyPairSigner()).address;
  const price = how === "yes" ? BTC_PRICE : BTC_PRICE - 1n;
  both(p, (client) =>
    setPriceAccount(client, proof, "pyth-btc-usd-devnet", {
      price,
      publishTime: deadline + 1n,
      prevPublishTime: deadline - 1n,
    }),
  );
  p.tracked.add(proof);
  clockAt(p, deadline + 30n);
  return stepOk(p, `resolve_campaign (${how})`, buildResolveCampaign({ campaign, metricAccount, proofAccount: proof }));
}
