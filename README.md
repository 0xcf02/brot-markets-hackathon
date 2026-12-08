# Brot Markets

**On-chain campaigns the chain answers.** Join YES or NO with SOL. Winners split the pot. No vote, no judge: the
program reads an on-chain account and records the result.

> **Network: Solana devnet, test SOL only. Not audited.**
> Submission to the *Perps and Prediction Markets* hackathon (Solana Foundation).

| | |
|---|---|
| Live demo | **https://v5.brot.markets** |
| Devnet program ID | [`6RQ6BrByCa3YXTYHg4hGZx2tKNAGZUjUd7pPfBHfoEqt`](https://explorer.solana.com/address/6RQ6BrByCa3YXTYHg4hGZx2tKNAGZUjUd7pPfBHfoEqt?cluster=devnet) |
| Public read API | `https://v5.brot.markets/api/v1` |
| Pitch | https://brot.markets/pitch (the team is introduced at the end) |
| Pitch video, 2 min | https://www.youtube.com/watch?v=UFeEe8A_N2Y |
| Pitch video with a demonstration | https://www.youtube.com/watch?v=Jb2NNd__3TY |
| Mobile demo video | https://www.youtube.com/watch?v=lwQi9KVlKI8 |
| Team | Introduced at the end of the pitch. Hackathon handles: **@hornetsbra**, **@kogepan** |

## What it is

Brot Markets is a prediction-market mechanic pointed at one job: **a measurable promise becomes a campaign that proves
itself.** A project (or anyone) opens a YES/NO campaign about something an on-chain account can answer: a token supply,
a pool's locked liquidity, a Pyth price, a stake pool's total. People take sides with SOL. At the deadline the program
reads the account and the winning side splits the pot. Nobody reports the result, and there is no committee, no token
vote and no AI judge.

Why Solana: resolution is a *read of another program's account* inside one transaction, priced by Pyth and settled in
the same block time as the entries. That is cheap and fast only on a chain with this account model.

## What is in this repository (and what is not)

| Path | What it is |
|---|---|
| `app/` | The Next.js site: campaign pages, entries signed in the wallet, opening a campaign, your entries, the record |
| `packages/sdk/` | `@brot/sdk`: transaction builders, readers and schemas over a Codama client generated from the program's IDL (`packages/sdk/src/idl/`) |
| `services/keeper` | Resolves and settles unattended; contested-pot re-read route; clock records |
| `services/indexer`, `services/api`, `services/rpc` | Indexer, the public read API, and an RPC relay so no browser holds an RPC key |
| `services/ledger`, `services/vitrine`, `services/icons` | Ledger reads, the showcase and the icon service |
| `tests/`, `scripts/` | SDK, site and keeper tests; Surfpool end-to-end runs; validator and devnet tooling |
| `docs/wiki`, `docs/api` | Public documentation (also at docs.brot.markets) |
| `android/` | A Solana Mobile web shell that connects through the Mobile Wallet Adapter |

> ### The on-chain program's source code is private
> The Solana program (Rust / Pinocchio) is **not** in this repository. It stays private until the pre-mainnet
> audit is done. Its public interface is: the deployed program above, its IDL and generated types in
> `packages/sdk/src/idl/`, and the SDK and tests that talk to it. **Read-only access to the program source is
> available to the judges on request:** message **@hornetsbra** or **@kogepan** on the hackathon site.
>
> Because of this, the 44 test files that embedded or read the program's source were removed from this history, and
> the suites that load the program binary cannot pass from this repository alone (see "Run it" below).

The code is under a view-only proprietary license (see `LICENSE`): you can read it to evaluate the project. Third-party
components keep their own licenses (see `ATTRIBUTIONS.md`).

## Run it

Needs [Bun](https://bun.sh) 1.4.2.

```bash
bun install                          # 9 workspaces
cp app/.env.example app/.env.local   # devnet endpoints
bun run dev                          # the site on http://localhost:3000
(cd app && bun run build)            # production build
bun test tests/site                  # or tests/sdk, services/, app/
```

Checked on 8 December 2026 with Bun 1.4.2 on a clean copy of this repository: `bun install --frozen-lockfile`
passes, the app's production build succeeds, the SDK typechecks (`tsc -p packages/sdk --noEmit`) and the dependency
rules (`depcruise`) pass.

**Tests.** The program's tests load its compiled binary, which is not published, so they fail here
(`Failed to add program`). Everything else passes:

| Suite | Pass | Fail |
|---|---:|---:|
| `app/` | 334 | 0 |
| `services/` | 1,518 | 174 |
| `tests/site` | 502 | 153 |
| `tests/sdk` | 348 | 402 |
| `tests/brot` (binary suites) | 50 (52 skipped) | 1,464 |
| **Total** | **2,752** | **2,193** |

Every failure comes from the missing binary: most say `Failed to add program`, and a few show it indirectly (a cleanup
step on a chain that never started). Tests that read internal documents or deploy files were removed or trimmed in this
public copy. The root `package.json` keeps only the scripts that can run here.

A few operator scripts under `scripts/` (devnet seeding and smoke runs, the Surfpool question runs, the end-to-end
stack, rehearsals) import deploy and team tooling that is not published, and they also need the private binary. They
are here as readable evidence of the December work and cannot be run from this repository.

## What we built between 1 and 8 December

The project did not start in this window. The repository's history begins on 1 October 2026 and builds on an earlier
frozen prototype (`pred-provable`); earlier versions were MIT-licensed until 19 October. **What follows is what was
added during the hackathon.** The dated commits are in this history: `git log --since=2026-12-01`.

Between 1 and 8 December (`git log --since=2026-12-01 --no-merges`, refreshed at each sync): **163 commits, about
25.1k lines added**: 55 fixes, 40 test commits, 33 features, 19 docs. Most of the change is in the SDK (110 files),
the binary and SDK test suites (129), the keeper (79) and the Surfpool runs (59).

1. **Brot's count of the ledger (R3).** A new family of questions that the program answers from a verified count of
   on-chain activity (bridge inflows, DEX volume, fees by program, launches). On the client: builders, summaries and
   mirrors in the SDK, catalogue rows and the plain-language sentence a participant reads of what Brot counts, and the
   poster's checks. Program side: ledger rules, an admin setter and a `ledger_post` instruction (visible here through
   the IDL and the SDK, not as source).
2. **House demonstrations and counter questions.** Site pages for question kinds 11 to 15, 17 and 18, and the counter
   subjects of the Cake and the pots (sources 6, 8 and 11) on the client.
3. **A contested-pot route in the keeper.** Stage-1 re-reads with proofs, the R3 clock record on its own cadence, a
   race's late touch kept across restarts, and guards on the keeper's daily call budget.
4. **Role-key rule.** A team or operator key can never join or buy in a campaign; the entry panel and the pot page
   show the program's own message for it. Operators of house openings are shown by role, never as a key beside a name.
5. **Market-hours window.** Gold and equities campaigns are refused outside weekday market hours on every cluster, and
   each opening asks for its own compute-unit limit, measured on every listed feed.
6. **End-to-end on Surfpool.** A matrix of question runs on an offline surfnet, built from captured mainnet accounts:
   price touch, supply burn, a pool's locked liquidity, a stake pool's total, house and counter demonstrations, and the
   contest legs of every pot format (57 files under `scripts/surfpool/`).
7. **Services read ahead of the program.** What a service reads is split from what a build offers; the indexer checks
   its cluster at start and says when the program is ahead of its build.
8. **The team-act lock.** A team key that holds an entry in a campaign can no longer confirm, void or contest that
   campaign's result (error 6411). The SDK's builders for the three team acts name the signer's entry, with tests for
   each act and a Surfpool run on both binaries. This program change is newer than the devnet demo, which still runs
   the earlier build; participants' flows are unchanged.

Program-side changes of the window (for example rule 3, the R3 ledger count and the weekday window) appear in the
commit messages and in the SDK and tests, but their Rust diffs are not part of this public history.

## Try it on devnet

The demo videos linked above show this flow live.

1. Install a Solana wallet (Phantom, Solflare or Backpack) and switch it to **devnet**.
2. Get test SOL from https://faucet.solana.com (choose devnet).
3. Open **https://v5.brot.markets** and connect your wallet.
4. Open a campaign from the list, read its rule and proof panel, and join **YES** or **NO** with test SOL.
5. Sign in the wallet, then find the entry under **your entries**.
6. After the deadline the keeper resolves and settles on its own. Winners are paid straight to their wallets, with no
   claim button.
7. To read without a wallet: `https://v5.brot.markets/api/v1/campaigns`.

### Real devnet transactions

One full campaign cycle on the v5 program, all finalized on devnet. It shows the product working end to end; what
was built in the hackathon window is the commit history, not these dates. The campaign's account was closed after
settlement (`CloseCampaign`), so its transactions are what remains.

| Step | When (UTC) | Transaction |
|---|---|---|
| Open the campaign | 2026-11-23 20:25 | [4fPwHL4G…8NQS](https://explorer.solana.com/tx/4fPwHL4GUfv9EijM9wRSroPy6UMs6qSL8HcAxV2yy4kQ4ZGXv3gHkhUqxvkNbLNf1wZdd5X9UbvJQp7eMpSe8NQS?cluster=devnet) |
| Join: take a side with test SOL | 2026-11-23 20:26 | [5PkXpXhd…FPPg](https://explorer.solana.com/tx/5PkXpXhdKVnFkm7G2yA3sshDqfCvoogH3sHrTG5WL9eLxqeLXd9gRu1Ky6cS7wfcmtauyUAwAZUYQaeyKmvRFPPg?cluster=devnet) |
| Resolve: the program reads the chain | 2026-11-30 20:24 | [66Cex49N…QbsG](https://explorer.solana.com/tx/66Cex49NJkacKeRntxBpbDQMBh6Z6xkBMoL8VWRSRsv96T5YTRSv7UTAVRw2kxrYkG8SYYDhFK87EybFwaDRQbsG?cluster=devnet) |
| Settle: the winner's entry and prize are paid | 2026-12-01 08:24 | [2hr9Ka8N…kuNr](https://explorer.solana.com/tx/2hr9Ka8NcKySTR5jsVXfgy2Eb8r4ngDEvNinAuD12PjaGw36nUNWBMJcvTChFaCW9UwzYJA4cK6yE1zrC7mikuNr?cluster=devnet) |
| Finalize | 2026-12-01 08:24 | [4nBiDzyr…3Pge](https://explorer.solana.com/tx/4nBiDzyrk7TfVPadAE39vHot377VStNNznqUGPFxBW9CeCEHbE1rFvix2CpRRYPLamvbDTXU98wh1pWd4HFw3Pge?cluster=devnet) |

Every transaction of the program: https://explorer.solana.com/address/6RQ6BrByCa3YXTYHg4hGZx2tKNAGZUjUd7pPfBHfoEqt?cluster=devnet

An older v1 program (`5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o`) is still deployed on devnet; the demo and this
submission use the v5 program above.

## Honest status

Devnet only. Unaudited. A closed beta has been running on devnet; there are no public users yet. The audit comes before
mainnet, and the program source is published only after it.
