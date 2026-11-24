/**
 * Purpose: the SDK's builders of the Cake's four instructions and of `reread_campaign` with kind 19's extra proofs,
 *          byte for byte against the Codama client generated from the Shank IDL (packages/sdk/src/idl/generated), the
 *          extra accounts appended as the program reads them [ORCH 2026-11-24]. The keeper's own builders
 *          (services/keeper/src/cake-ix.ts) live on `sprint-47-qs`, which this branch does not hold, so this test holds
 *          the SDK's to the client both are built on; the keeper switches to the SDK's builders in a later pass. Needs
 *          no binary.
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Instruction } from "@solana/kit";

import { Currency, Format, SubjectSource } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as C from "../../packages/sdk/src/idl/generated";
import * as P from "../brot/program";

const shape = (ix: Instruction) => ({
  program: ix.programAddress,
  data: Array.from(ix.data ?? []),
  accounts: (ix.accounts ?? []).map((a) => [a.address, a.role]),
});
const ro = (address: string) => ({ address, role: AccountRole.READONLY }) as never;
const ZERO = "11111111111111111111111111111111" as never;

describe("the Cake's builders against the Codama client", () => {
  test("cake_create, cake_record, cake_resolve, cake_release and a kind 19 re-read, byte for byte", async () => {
    const payer = await generateKeyPairSigner();
    const [a, b] = [(await generateKeyPairSigner()).address, (await generateKeyPairSigner()).address];
    const campaign = await P.campaignPda(1_947n);
    const cake = await P.cakePda(campaign);
    const config = await P.configPda();
    const subjects = [
      { source: SubjectSource.StakePoolYield, group: 0, pool: a },
      { source: SubjectSource.StakePoolYield, group: 1, pool: b },
    ];
    const ask = {
      format: Format.Duel,
      subjects,
      deadlineAt: 1_800_000_000n,
      epochStart: 900n,
      epochEnd: 903n,
      currency: Currency.Usdc,
      orderDesc: true,
    };
    const padded = Array.from({ length: 10 }, (_, i) => ({
      source: subjects[i]?.source ?? SubjectSource.PythPrice,
      field: 0,
      group: subjects[i]?.group ?? 0,
      direction: 0,
      feedIndex: 0,
    }));
    const codamaCreate = C.getCakeCreateInstruction({
      payer,
      config,
      cake,
      campaign,
      format: Format.Duel,
      subjectCount: 2,
      answerCount: 2,
      content: {
        deadlineAt: 1_800_000_000n,
        epochStart: 900n,
        epochEnd: 903n,
        currency: Currency.Usdc,
        orderDesc: true,
        line: 0n,
        minGap: 0n,
        mint: ZERO,
        ruleHash: new Uint8Array(32),
      },
      subjects: padded,
      operators: [ZERO, ZERO],
    });
    const pairs: [Instruction, Instruction][] = [
      [
        await T.buildCakeCreate({ payer, campaign, ask }),
        { ...codamaCreate, accounts: [...codamaCreate.accounts, ro(a), ro(b)] },
      ],
      [
        await T.buildCakeRecord({ owner: campaign, what: "baseline", subjects: [0, 1], accounts: [a, b] }),
        (() => {
          const ix = C.getCakeRecordInstruction({ cake, owner: campaign, what: 0, subjects: 0b11, at: 0n });
          return { ...ix, accounts: [...ix.accounts, ro(a), ro(b)] };
        })(),
      ],
      [
        await T.buildCakeResolve({ owner: campaign }),
        C.getCakeResolveInstruction({ cake, owner: campaign, radius: 0n }),
      ],
      [
        await T.buildCakeRelease({ owner: campaign, payer: a }),
        C.getCakeReleaseInstruction({ cake, owner: campaign, payer: a }),
      ],
      [
        await T.buildRereadCampaign({ campaign, metricAccount: cake, proofAccount: a, extraProofs: [b, a, b] }),
        (() => {
          const ix = C.getRereadCampaignInstruction({ campaign, config, metricAccount: cake, proofAccount: a });
          return { ...ix, accounts: [...ix.accounts, ro(b), ro(a), ro(b)] };
        })(),
      ],
    ];
    for (const [sdk, codama] of pairs) expect(shape(sdk)).toEqual(shape(codama));
  });
});
