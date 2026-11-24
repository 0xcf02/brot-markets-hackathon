/**
 * Purpose: the Cake's four instructions (QUESTION-FORMATS-SPEC 1.0.3 section 5.1: 53, 54, 60 and 61) in pairs for the
 *          SDK's builders test: each built by the SDK (packages/sdk/src/tx/builders/cake.ts), then by the test kit that
 *          every LiteSVM test of kind 19 sends (tests/brot/questions-cake-kit.ts, questions-cake-flow.ts). The kit names
 *          a price by its feed's symbol; the SDK by the feed's index in the devnet list, which the kit's `FEEDS` holds.
 * Version: 0.1.0
 * Sprint:  47 (lane qw: the Cake and kind 19)
 */
import type { Address, Instruction, TransactionSigner } from "@solana/kit";

import { Currency, Format, SubjectSource } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { cakeRecordIx, cakeReleaseIx, cakeResolveIx } from "../brot/questions-cake-flow";
import { cakeCreateIx, FEEDS, Source, type CakeAsk } from "../brot/questions-cake-kit";

/** An instruction as the pair tests compare it: its program, its bytes, each account with its role. */
export const shape = (ix: Instruction) => ({
  program: ix.programAddress,
  data: Array.from(ix.data ?? []),
  accounts: (ix.accounts ?? []).map((a) => [a.address, a.role]),
});

const DEADLINE = 1_800_000_000n;

/** A SOL-against-ETH duel in USDC, B's change the lower (`order_desc`), a demonstration's two operators. */
const priceDuel = (operators: Address[]) => ({
  kit: {
    format: Format.Duel,
    subjects: [
      { source: Source.PythPrice, group: 0, feed: "SOL" },
      { source: Source.PythPrice, group: 1, feed: "ETH" },
    ],
    deadlineAt: DEADLINE,
    usdc: true,
    orderDesc: 1,
    operators,
  } satisfies CakeAsk,
  sdk: {
    format: Format.Duel,
    subjects: [
      { source: SubjectSource.PythPrice, group: 0, feedIndex: FEEDS.SOL.index },
      { source: SubjectSource.PythPrice, group: 1, feedIndex: FEEDS.ETH.index },
    ],
    deadlineAt: DEADLINE,
    currency: Currency.Usdc,
    orderDesc: true,
  } satisfies T.CakeAsk,
});

/** F2 over two stake pools' summed sizes, a line of 10 SOL, epochs E0 and E1: the pools after the listed slots. */
export const poolLine = (a: Address, b: Address) => ({
  kit: {
    format: Format.OverUnder,
    subjects: [
      { source: Source.StakePoolSize, pool: a },
      { source: Source.StakePoolSize, pool: b },
    ],
    deadlineAt: DEADLINE,
    epochStart: 901n,
    epochEnd: 905n,
    line: 10n * P.SOL,
  } satisfies CakeAsk,
  sdk: {
    format: Format.OverUnder,
    subjects: [
      { source: SubjectSource.StakePoolSize, pool: a },
      { source: SubjectSource.StakePoolSize, pool: b },
    ],
    deadlineAt: DEADLINE,
    epochStart: 901n,
    epochEnd: 905n,
    line: 10n * P.SOL,
  } satisfies T.CakeAsk,
});

/** The four pairs, one per instruction: the SDK's, then the kit's. */
export async function sdkPairs47(
  who: TransactionSigner,
  other: Address,
  campaign: Address,
): Promise<[Instruction, Instruction][]> {
  const cake = await P.cakePda(campaign);
  const duel = priceDuel([other, who.address]);
  return [
    [
      await T.buildCakeCreate({ payer: who, campaign, ask: duel.sdk, operators: [other, who.address] }),
      await cakeCreateIx(who, campaign, duel.kit),
    ],
    [
      await T.buildCakeRecord({ owner: campaign, what: "measure", subjects: [0, 1], accounts: [other, who.address] }),
      cakeRecordIx(cake, campaign, 1, 0b11, [other, who.address]),
    ],
    [await T.buildCakeResolve({ owner: campaign }), cakeResolveIx(cake, campaign)],
    [await T.buildCakeRelease({ owner: campaign, payer: other }), cakeReleaseIx(cake, campaign, other)],
  ];
}
