<p align="center">
  <img src="docs/product/poses/small/14-pao-inteiro.png" alt="The Brot loaf" width="150" />
</p>

<h1 align="center">brot.markets</h1>

<p align="center">
  <strong>On-Chain Campaigns the chain answers.</strong><br />
  Join YES or NO with SOL. Winners split the pot. No vote, no judge.<br />
  <em>Proof &gt; Promises.</em>
</p>

<p align="center">
  <a href="https://github.com/lglucas/Bakedtruth/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/lglucas/Bakedtruth/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="Network: Solana devnet" src="https://img.shields.io/badge/network-Solana%20devnet-eea546?style=flat-square&labelColor=10151c" />
  <img alt="Audit: not yet" src="https://img.shields.io/badge/audit-not%20yet-eea546?style=flat-square&labelColor=10151c" />
  <img alt="Oracle: the chain" src="https://img.shields.io/badge/oracle-the%20chain-eea546?style=flat-square&labelColor=10151c" />
  <img alt="License: proprietary" src="https://img.shields.io/badge/license-proprietary-eea546?style=flat-square&labelColor=10151c" />
</p>

> **gm.** This is devnet. Test SOL only, no real money. The program is **not audited**. A closed beta has been running
> on our Discord since 27 October 2026. Still baking.

## What this is

Brot Markets runs **On-Chain Campaigns** on Solana: a YES/NO question that an on-chain account answers.

A project that promised its holders something measurable ("we burn 100M tokens by Nov 30", "we lock the liquidity on
Meteora") opens a campaign on it and funds the prize. Its community takes sides with SOL. At the deadline the program
reads the target account, and the winning side splits the pot. Nobody reports the result: no committee, no token vote,
no AI model, no "source: trust me bro".

It is the prediction-market mechanic pointed at one job: a milestone becomes a campaign that proves itself. And the
creator earns on every entry, so whoever opens a campaign has a reason to bring people to it.

### The degen summary

- Roadmaps are promises. Accounts are proof. We only read accounts.
- One pot per campaign, all in SOL. No order book, no outcome tokens, no early exit, no cap.
- The oracle is the chain. It has no Discord and it does not take DMs.
- Devnet, unaudited, test money. Anyone telling you otherwise is not us.

## How a campaign works

> _"One pot. No order book."_ — Baked

These are the rules of the program running on devnet today. The next version, v5, changes several of them; they are in
[What v5 changes](#what-v5-changes).

1. **Open.** Any wallet opens a campaign for US$500 in SOL, priced at the Pyth SOL/USD feed. 90% goes into the pot as
   the prize and 10% is Brot's opening fee. The team and launch partners open free. A campaign runs from 3 to 90 days.
2. **Join.** Bakers join YES or NO with SOL, from 0.01 SOL. No sign-up: a wallet is enough.
3. **Lock.** The program refuses new entries once the outcome is knowable on-chain. There is no sniping an answer that
   is already sitting in the account, and an entry that lands after the YES proof is refunded whole.
4. **Resolve.** Any wallet can call `resolve_campaign`. The caller chooses nothing: the program reads the account and
   records YES, NO or Void. A YES can be recorded as soon as the fact is on-chain, a NO only after the deadline. The
   campaign's review window opens: 12 hours for a campaign opened since 2026-11-17, whatever its duration.
5. **Settle.** After the window anyone can crank the settlement. Winners are paid straight to their wallets. There is
   no claim button. Our keeper cranks it anyway, so nobody has to.

Brot keeps 10% of the losing side. The creator earns 1% of the entries, paid out of the losing side and never out of a
winner's own entry.

```text
EXAMPLE · NOT A LIVE CAMPAIGN

"Does $LOAF burn 100M tokens by Nov 30?"      opened for US$500; say SOL is at $200, so 2.5 SOL
                                              2.25 SOL prize  +  0.25 SOL opening fee

YES side    30.00 SOL
NO side     70.00 SOL
Answer      YES, read from the mint's supply

Brot         7.00 SOL    10% of the losing side
Creator      1.00 SOL    1% of the 100 SOL of entries
Winners     94.25 SOL    30 + 70 - 7 - 1 + 2.25, split by what each put in

A baker with 3 SOL on YES holds 10% of the winning side and receives 9.425 SOL.
```

When it does not go to plan:

- **Only one side showed up.** Everyone gets their entry back. Each entry after the first baker's pays a 1% fee, the
  prize returns to whoever opened, and there is no creator share.
- **Void.** The account could not be read after the deadline, the Pyth feed went stale, or the team voided the campaign
  inside the review window. Every entry is refunded whole and the prize returns to whoever opened.

## What v5 changes

> _"New oven. Same bread."_ — Baked

v5 is the program that goes to mainnet. Ronaldo wrote it from his specification,
[`docs/technical/V5-PROGRAM-SPEC.md`](docs/technical/V5-PROGRAM-SPEC.md) (frozen at gate G0 on 25 October and amended
only at gates since; `main` holds 1.0.1, `v5/integration` the current 1.0.12). Its foundations are on `main` (Sprint 23: the v2 account layouts and the new program id);
the rest, Sprints 24 to 38, lives on the `v5/integration` branch. It is built and tested, and **it has not been sent to
any cluster yet**: devnet still runs the program above.

What changes for a creator and a baker:

| | Today | v5 |
| --- | --- | --- |
| Opening price | US$500, 90% prize, 1% creator share | Three tiers: **Loaf** US$500 (85% prize, 1% share), **Batch** US$2,500 (80%, 1.2%), **Bakery** US$10,000 (75%, 1.5%) |
| Free openings | Team keys, with no prize | Levain credits for partner KOLs, and house campaigns, which Brot opens and whose share goes to Brot |
| Duration | 3 to 90 days | 15 minutes at least, no maximum |
| Review window | 6 hours | 12 hours for every campaign, whatever its duration (since 2026-11-17; set in the config, each campaign keeps the window it opened with) |
| Minimum entry | 0.01 SOL | US$1, converted to SOL at opening |
| Same question twice | Allowed | Refused: one campaign per question |
| Changed your mind? | No way out | The creator cancels before the first entry |
| Added prizes | None | Sponsors add US$500 to 5,000, up to three per campaign |
| Seeders | None | Seeder entries of US$500 to 5,000, flagged, in the first half of the entry window |
| Points | Off-chain | The US$ value of each join recorded on-chain, plus entry vouchers (Crumbs) |
| Readers | Six kinds, two closed on mainnet by compile flags | The same six, each switched on or off at runtime |

Built in, switched off: USDC campaigns, co-creators and the Fornada (a ticket pot across campaigns) wait for V1. The
Turbo (an optional 5% side pool) stays out of the mainnet set for now. The open API with keys is built and off.

What changes in the powers: each role has its own key; the admin opens no campaign; the key that opened a campaign never
judges it; and on mainnet the admin is a Squads multisig.

Around the program, v5 adds the **ledger** (`services/ledger`), which keeps what the chain cannot give back (the BD and
sponsor registries, the payout statements, the Crumbs) and never holds a key that moves money. It also adds a keeper and
an indexer for the new accounts, a team panel with one page per role (balances, keys, roles, switches, house, sponsors,
seeders, KOLs, BDs, payouts, Crumbs, the Discord tools) that prepares Squads proposals and stores no key, the v5 site,
and the audit package in `docs/audit/`.

What is left before v5 is live: the devnet deploy (`deploy/devnet/V5-DEPLOY.md`), merging `v5/integration` into `main`,
the server cutover (`deploy/v5-cutover.md`) and the partners' review of the latest decisions.

## What the chain can answer

> _"I only believe accounts."_ — Baked

Six kinds. The list is closed on purpose: one reader per file, and no generic "read anything" reader.

| Kind | The question | What the program reads | On devnet today |
| --- | --- | --- | --- |
| `PriceTouch` | Does the price touch X by the deadline? | A Pyth price account, from the upgraded receiver only | Running |
| `SupplyAtMost` | Is the supply at or below X by the deadline? (the burn) | An SPL mint with no mint authority | Running |
| `DammV2LockedAtLeast` | Is at least X of liquidity permanently locked? | A Meteora DAMM v2 pool | Tested on mainnet account bytes; there is no devnet pool to read |
| `StakePoolTvlAtLeast` | Does the stake pool hold at least X in epoch N? | An SPL stake pool | Tested on mainnet account bytes |
| `StakeAtLeast` | Does the validator have at least X staked in epoch N? | The epoch stake of a vote account | Switched off until a YES is recorded on devnet |
| `DbcGraduated` | Does a Meteora launch curve complete by the deadline? (the graduation) | A Meteora DBC pool and the config it names: priced in SOL, 85 SOL or more, at least 10% still to raise when it opens | Running since 13 October. Tested on mainnet account bytes and on Surfpool's mainnet fork. YES can be bought by anyone who pays the rest of the curve |

In v5 every kind has a runtime switch. The mainnet set opens the first four at launch; `StakeAtLeast` and `DbcGraduated`
wait.

What it will not answer: elections, football, "is this a good project", holder counts, a dashboard's TVL, or anything a
human would have to type in. If no Solana account holds the answer, there is no campaign.

Every third-party layout (Pyth, SPL mints, stake pools, DAMM v2, vote accounts, DBC pools and configs) is tested against
real mainnet account bytes kept in `tests/fixtures`, with a SHA-256 per file.

## Can it be rigged?

> _"It's a read. Not a vote."_ — Baked

Fair question. This is the part with no jokes in it.

- **The creator** controls one thing: whether it keeps its promise. YES wins only if it does.
- **The wallet that resolves** chooses nothing, and `resolve_campaign` refuses to run inside another program's call.
- **The facts** are the kind that cannot be undone: a burn on a mint with no mint authority, liquidity that is
  permanently locked, a price touch proven by a fully verified Pyth update.
- **Entries stop** once the outcome is knowable, so nobody joins a campaign that is already decided.
- **Balances are bookkept** in the campaign account and never read from a vault's balance. Sending lamports to a vault
  changes nothing.
- **Every instruction emits one event**, numbered in sequence per campaign, so anyone can replay what happened.

What our keys can do, all of it:

- **A team key** (up to five, one per person) can, inside the review window, confirm the result early or void the
  campaign. A void refunds everyone, records its reason and emits an event. A team key cannot turn a YES into a NO, or
  a NO into a YES.
- **A team key** can also pause new entries and new campaigns. The pause never stops a payout, and only the admin
  lifts it.
- **The admin key** changes fees and creation parameters, inside ceilings compiled into the program: at most 10% of
  the losing side for Brot and at most 1% of the entries for the creator. Campaigns already open keep the values they
  started with.
- **The admin key** also names the team keys and the wallet that receives Brot's fees, and hands the admin role over
  in two steps.

v5 tightens this: the admin opens no campaign, a team key opens only house campaigns, and no key judges a campaign it
opened.

What is not solved yet:

- The program is upgradeable, and on devnet one key holds the upgrade authority. That is fine for test money and not
  fine for real money. On mainnet the authority is a Squads multisig.
- Nothing here has been audited. Everything above is our claim and our tests, not a third party's. The code audit
  comes before the launch, and the launch date comes after it.

## What is baked and what is still dough

> _"Still baking."_ — Baked

As of 2 November 2026.

**The product**

| Piece | State |
| --- | --- |
| Program, `programs/brot-markets` (Rust, Pinocchio) | **Baked, on devnet.** The full cycle (open, join, resolve, settle) has run end to end on the v1 build (tag `pre-v5`), which still sits on devnet beside v5 |
| v5 program | **On devnet since 2026-11-03**, behind [v5.brot.markets](https://v5.brot.markets), the only devnet site. About 50 instructions, on `main`. See [What v5 changes](#what-v5-changes) |
| SDK, `packages/sdk` (`@brot/sdk`) | **Baked.** `read`, `tx` and `schemas` over the Codama client generated from the Shank IDL |
| Keeper, `services/keeper` | **Baked, on devnet.** Resolves, settles and pays unattended since mid-October. The standby and the watchdog are written, with no second machine running them |
| Indexer, read API and RPC relay | **Baked, on devnet.** The API answers at `brot.markets/api/v1`, and `brot.markets/rpc` relays the few RPC calls our clients make, so no browser holds an RPC key |
| Site, `app/` (Next.js) | **Baked, on devnet, in a closed beta.** [`brot.markets/dev0x`](https://brot.markets/dev0x): open campaigns, YES/NO entries signed in your wallet, opening a campaign, your entries, the record and the leaderboard. Beta testers come in through our Discord since 27 October |
| Landing, `services/landing` | **Live.** The root [`brot.markets`](https://brot.markets/) is still the coming-soon page with the waitlist: "closed beta now; the launch date comes right after the code audit". It also serves the welcome page for partners, the privacy and terms pages and the deck |
| Brotpedia, [`docs.brot.markets`](https://docs.brot.markets/) | **Live since 31 October, indexed.** Start here, How it works, Reading, People and the News blog. The papers (Roll, Baguette, Pullman) are in the oven |
| Android app, [`android/`](android/) | **In the oven.** A Solana Mobile web shell around the site that connects through the Mobile Wallet Adapter. The devnet APK is in the [releases](https://github.com/lglucas/Bakedtruth/releases/tag/android-devnet-v0.1.0). Not on the Solana dApp Store yet |
| Audit | None yet. The audit package is in `docs/audit/`; the audit comes before the launch |
| Mainnet | No date. It comes after the audit and its fixes, with v5 |

**The team's own tools**, behind a signed-in wallet from the team's list, never public:

| Piece | State |
| --- | --- |
| Team panel, `brot.markets/dev0x/admin` | **Live since 19 October.** Sign-in is a signed message, never a transaction. Tabs: Dashboard (volume, TVL, fees, revenue, active wallets, retention), Wallets (the program's keys and vaults, with simulated changes for the multisig), Bot-Discord, Brioche, Pretzel, Vitrine and a link to the team webmail. KOLs and BDs wait for v5 |
| Brioche, `services/brioche` | **Live.** The team's board: boards, lists and cards, checklists, comments, files, notices by Discord DM, list and calendar views, search and shortcuts. Since 2 November agents can work the board through Pretzel |
| Pretzel, `services/pretzel` | **Live.** The team's AI hub: each partner's provider keys, sealed on the server and shown only by their last four characters, and the kitchen where agents run orders with the hub's tools |
| Vitrine, `services/vitrine` | **Live since 2 November.** The outreach dashboard: the leads from the first email to the table, the sending machine and its limits, the rates, and the leads that bit |
| Discord bot, `services/discord-bot` | **Live.** Email verification and the beta door, tickets that become GitHub issues, meeting minutes, the partners' alerts, the campaign feed and Brioche's notices |

No public users yet. We say so because someone will check.

Devnet program id:
[`5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o`](https://explorer.solana.com/address/5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o?cluster=devnet).
The v5 program id, `6RQ6BrByCa3YXTYHg4hGZx2tKNAGZUjUd7pPfBHfoEqt`, is declared in the code and not deployed yet.
The order of the work is in [`docs/SPRINTS.md`](docs/SPRINTS.md), and what changed is in [`CHANGELOG.md`](CHANGELOG.md).

## Run it

You need Bun 1.4.2, Rust 1.89 (pinned by `rust-toolchain.toml`), the Solana CLI 3.1.x and, for the IDL, shank-cli 0.4.9.

```bash
bun install
cargo install --locked --version 0.4.9 --root target/tools shank-cli   # once: the IDL step needs it
bun run build:program        # cargo build-sbf into target/deploy, then the IDL
bun run test                 # TypeScript suites on LiteSVM, in-process, no validator
bun run test:rust            # host tests and Mollusk
bun test services/keeper     # the keeper, no cluster needed
bun run lint
```

The suites load the program binary, so build before testing after any program change. The SDK's own tests
(`tests/sdk/`) need no binary.

`main` carries the v5 line, and so does what runs: the v5 program on devnet and `v5.brot.markets` on our server. The
v1 build (tag `pre-v5`, `36bffb7`) still sits on devnet until its services are switched off. To run the site locally
against devnet:

```bash
API_RPC_URL=https://api.devnet.solana.com API_CLUSTER=devnet bun services/api/src/main.ts   # 127.0.0.1:4220
cp app/.env.example app/.env.local
bun run dev                  # the site on http://localhost:3000
(cd app && bun run build)    # the production build
```

The Android app needs JDK 17, Gradle 9.7.1 and the Android SDK; the details are in
[`android/README.md`](android/README.md).

```bash
cd android && gradle wrapper --gradle-version 9.7.1 && ./gradlew assembleDebug
```

To watch a whole campaign cycle, run `bun run smoke:devnet`. It acts on a local cluster by default and touches devnet
only with `-- --cluster devnet`. The deploy procedure is in [`deploy/devnet/README.md`](deploy/devnet/README.md), and
the server's in [`deploy/vps/README.md`](deploy/vps/README.md).

CI builds the program and runs all of the above. It fails when the committed IDL or the code map is stale, and when a
branch adds something shaped like a credential.

The server that runs the site and the services backs itself up every hour to S3, encrypted before it leaves, with the
last 3 hours, 7 days, 4 weeks and 6 months kept; how it works, how to restore and what it costs are in
[`docs/technical/BACKUP.md`](docs/technical/BACKUP.md).

## Repository map

```text
programs/brot-markets/   the program: state, checks, readers, instructions, math, events
packages/sdk/            @brot/sdk: read, tx, schemas, the Shank IDL and the Codama client
services/keeper/         the bot that resolves, settles and pays campaigns
services/indexer/        a copy of what the program did, rebuilt from the chain; ranks, points and KPIs
services/api/            the read API behind brot.markets/api/v1
services/rpc/            the /rpc relay: the only path from a browser to a paid RPC
services/landing/        brot.markets and docs.brot.markets: coming-soon page, waitlist, Brotpedia, news, legal, deck
services/discord-bot/    our Discord bot: verification, beta door, tickets, minutes, alerts, notices
services/brioche/        the team's board
services/pretzel/        the team's AI hub
services/vitrine/        the outreach dashboard's private API
services/ledger/         v5: what the chain cannot give back, kept off-chain
tests/                   LiteSVM suites, SDK contract tests and the mainnet fixtures
scripts/                 IDL build, devnet smoke and seed, deploy and team commands
deploy/                  the devnet deploy procedure and the server files
docs/                    business plan, technical plan, v5 spec, sprints, audit, legal and product
knowledge-base/          research, with sources
session-log/             why each decision was made
prototype-lab/           the design directions and the campaign screens
app/                     the campaign site and the team panel (Next.js), at brot.markets/dev0x
android/                 the Android app: a Solana Mobile web shell around the site
```

Not everything here is on `main` yet. Pretzel, Vitrine and the bot's latest features arrive with the pull request that
carries what is live (lglucas/Bakedtruth#50); the ledger and the rest of v5 with `v5/integration`
(lglucas/Bakedtruth#34); the Brotpedia's pages with their own pull request. [`CODEMAP.md`](CODEMAP.md) lists every code
file on the branch you are reading, with one line on what it does.

## Under the crust

House rules for the program. They are checked by CI, not by good intentions.

- **Pinocchio, no Anchor.** Every check Anchor used to make is written by hand, has its own error code and its own
  negative test. A mutation script removes each check and shows its tests fail.
- **One instruction per file, one reader per file,** under 200 lines each.
- **Checked math only.** Clippy denies unchecked arithmetic and truncating casts in the crate.
- **Owner first.** The owner of an account is checked before a single byte of it is read.
- **The money math is pure,** and the SDK replays its test vectors, so the client and the program agree to the
  lamport.
- **Layouts are pinned.** Fixed little-endian accounts with a tag and a version. Enums are appended, never reordered.
  Error codes are appended, never reused.

The full design is in [`docs/technical/TECHNICAL-PLAN.md`](docs/technical/TECHNICAL-PLAN.md), and v5's in
[`docs/technical/V5-PROGRAM-SPEC.md`](docs/technical/V5-PROGRAM-SPEC.md).

## Where this came from

It started as `pred-provable`, "Provable KPI Markets", an Anchor program by Ronaldo Pereira in which a sponsor sold
discounted YES tokens as a bounty on an on-chain goal. In October 2026 we redefined the product as pot-based campaigns
and rewrote the program on Pinocchio. What carried over is the best idea in it: **resolution is a read, not a
judgement.** Its readers were ported and the old program left the workspace, with the Anchor toolchain.

`ECONOMICS.md`, `RESOLVERS.md`, `NAMING.md`, `PRIVACY_PLAN.md` and `OPTIMIZATION.md` at the root describe that earlier
program. They stay as its record and are not the product.

The repository also carries the AI Dev Operating System by Lucas Galvão (`.claude/`, `WIZARD.md`, `START-HERE.md`): the
rules, review agents and session logs we work under. We ship with Claude Code. Humans make the product decisions and
press merge.

## The bakers

| Who | What |
| --- | --- |
| Bernardo Nery | Head Baker · CEO |
| Lucas Galvão | Chief Oven Officer · COO and CLO |
| Ronaldo Pereira | Chief Toasting Officer · CTO |
| Baked | Mascot. Grumpy. Believes only accounts |

[brot.markets](https://brot.markets/) · [docs.brot.markets](https://docs.brot.markets/) ·
[@brotmarkets on X](https://x.com/brotmarkets)

## FAQ, asked the way you would ask it

**wen mainnet?**
No date yet. The code audit comes first, and the launch date right after it.

**wen site?**
It is up: [`brot.markets/dev0x`](https://brot.markets/dev0x), on devnet, in a closed beta that you join through our
Discord.

**what is v5?**
The program that goes to mainnet: tiers, 15-minute campaigns, sponsors, seeders, one campaign per question and a
multisig admin. Built, tested, not deployed yet. See [What v5 changes](#what-v5-changes).

**who decides who wins?**
An account. `resolve_campaign` reads it. Nobody types the answer in.

**can the devs rug the result?**
They can void a campaign inside the review window, which refunds everyone. They cannot pick a winner. They also hold
the upgrade key on devnet, which is one of the reasons this is still devnet. See [Can it be rigged?](#can-it-be-rigged)

**can I open a campaign about the election, my ex, or the vibes?**
No. If no Solana account holds the answer, there is no campaign.

**why bread?**
_Brot_ is German for bread. Also, good dough needs proof. So do promises.

**why is the loaf angry?**
He has read too many roadmaps.

**is this financial advice?**
It is a loaf of bread. No.

## Fine print

Brot Markets is in a test phase on Solana devnet, with test tokens. The program is not audited. Nothing in this
repository is an offer or an invitation to put in real money, and availability by country has not been decided.

[Privacy](https://brot.markets/privacy)

Found a hole in the program? Tell us before you tell the timeline: [@brotmarkets](https://x.com/brotmarkets).

## License

Proprietary, all rights reserved. Reading the code grants no right to use it. See [`LICENSE`](LICENSE).

<p align="center">
  <img src="docs/product/poses/small/e02-cetico.png" alt="Baked, the Brot Markets mascot, looking skeptical" width="120" /><br />
  <sub><em>"Prove it."</em></sub>
</p>
