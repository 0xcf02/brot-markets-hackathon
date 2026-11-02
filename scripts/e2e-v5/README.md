# The local v5 stack and its pre-beta pass (Sprint 36, lane s36b)

The v5 program, its services and the site, together, on this machine only. Nothing listens beyond `127.0.0.1`, every
port is in 4300 to 4309 (or the ten from `E2E_PORT_BASE`, with the unit `bt-<E2E_LANE>-stack`: lane s36f1 ran
`E2E_PORT_BASE=4310 E2E_LANE=s36f1`, each port below plus 10), and the stack's systemd unit lets no packet in or out
but loopback (`IPAddressDeny=any`, `IPAddressAllow=localhost`: the kernel drops the rest). `stack.sh status` proves it
on each run (`egress.sh`: a connect from inside the unit's cgroup to this machine's own non-loopback address must be
dropped). No devnet, no mainnet, no Hermes, no Umami, no Discord. What runs outside that unit is not filtered by it:
the site's build fetches its two Google fonts once (`app/lib/fonts.ts`), and the browser is yours (the pass's own
Chromium aborts every request and WebSocket off this machine and resolves no name but `localhost`).

| Port       | What                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 4300, 4301 | Surfpool 1.6.0, `--offline` (RPC, WebSocket), brot-markets at its declared id, the config from `deploy/devnet/init-params.json` |
| 4302       | the indexer (`services/indexer`)                                                                                                |
| 4303       | the read API (`services/api`), with the Crumbs routes forwarded to the ledger                                                   |
| 4304, 4305 | the keeper (settlement) and the house opener (`services/keeper`, `KEEPER_MODE=house`)                                           |
| 4306       | the `brot-rpc` relay (`services/rpc`): the site's RPC, as on the server                                                         |
| 4307       | the ledger (`services/ledger`), its price source off (it takes an `https://` RPC only)                                          |
| 4308       | the site (`next start` of a production build) and the team panel at `/admin`                                                    |
| 4309       | Surfpool's Studio port (Surfpool 1.6.0 binds it even with `--no-studio`)                                                        |

## The one command

From PowerShell on Windows, in any checkout of `v5/integration` once this lane is merged (here the lane's worktree,
`~/projects/bt-s36b`, as the example; use your own checkout's path):

```powershell
wsl.exe -d BROT --exec bash -lc 'source ~/.cache/brot-setup/env.sh; cd ~/projects/bt-s36b && bash scripts/e2e-v5/stack.sh up --switches off'
```

`--switches off` is the launch shape (the file as it is: the six MVP features on, the V1 switches off). `--switches on`
adds the V1 switches as the test kit's `BROT_V1_SWITCHES=on` does (USDC, CO_CREATOR and FORNADA, bits 8 to 10) and a
local USDC mint (the real mint's captured bytes, written at its address). It takes about three minutes: the chain, the
services, then the site's build. Then open **http://localhost:4308** in your Windows browser (always `localhost`, not
`127.0.0.1`: the relay and the panel name that one origin). WSL forwards Windows' `localhost` to a server that listens
on WSL's `127.0.0.1` (checked on 2026-10-31 with this stack's unit: 200 from PowerShell).

- `bash scripts/e2e-v5/stack.sh status`: every listener of the unit, the memory, the health of each part.
- `bash scripts/e2e-v5/stack.sh down`: stops the stack's unit, and nothing else. Left up, the unit stops itself after
  8 hours (`STACK_MAX_HOURS`, 1 to 99; `up` prints the time); an interrupted `up` stops what it started.
- The build in `app/.next` is this run's: built for the local relay and API, with this run's throwaway team wallets.
  Build the site again (`cd app && bun run build`) before using that checkout's `app/.next` for anything else.
- Each run keeps its keys, data and logs in `~/.cache/bt-qa/<run>/` (never the repository); `current` names the last.

Only one Surfpool may run on this machine: `up` refuses if another runs, and holds the Surfpool lock while it is up.

## Your own wallet on the local cluster

The site signs through the wallet you connect, and the wallet sends through its own RPC: point it at
`http://localhost:4300` **before** you connect it: the local site is built with `NEXT_PUBLIC_CLUSTER=devnet` (its
explorer links), so a wallet left on the real devnet would show "devnet" and fail on the local blockhash. Nothing below
was checked here or taken from a cited page, so every item is **[to verify]** until someone tries it on this stack.

| Wallet   | Custom localhost RPC                                                                                            | Where                                                        |
| -------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Solflare | unknown **[to verify]**                                                                                         | perhaps Settings, Network, a custom node URL **[to verify]** |
| Backpack | unknown **[to verify]**                                                                                         | perhaps Settings, Solana, RPC connection **[to verify]**     |
| Phantom  | unknown **[to verify]**: its Developer settings list mainnet, devnet and testnet; a localhost RPC was not found | **[to verify]**                                              |

**Fund it, on the local surfnet only:**

```powershell
wsl.exe -d BROT --exec bash -lc 'cd <your checkout> && bash scripts/e2e-v5/stack.sh fund <your address> 100'
```

To act as a role (the admin in `/admin/switches`, a team key in the panel, the credits authority), import that role's
throwaway key from `~/.cache/bt-qa/<run>/keys/<role>.json` into a test wallet. Those keys exist for one run only; never
use them, or that wallet, for anything else.

## The pass

`scripts/e2e-v5/pass.sh [--switches off|on]` brings the stack up, runs the Playwright journeys of `tests/e2e-v5/`
against it with a test-only injected wallet, writes the gallery (`~/.cache/bt-qa/<run>/index.html`: every screen at
1440 and 390 px, light and dark) and the numbers (`pass.txt`), then stops the stack, also when it is interrupted
(Ctrl-C, `job.sh stop`). `--keep` leaves it up, outside heavy.sh and job.sh only. As a job:

```bash
SURFPOOL=1 ~/.cache/bt-orch/job.sh start s36b-pass-off bash scripts/e2e-v5/pass.sh --switches off
```

The report of the last pass is `docs/qa/PRE-BETA-REPORT.md`.

## Against devnet, with your own wallet (lane s36e)

The same services and site, on this machine, against the v5 program **deployed on devnet** at
`6RQ6BrByCa3YXTYHg4hGZx2tKNAGZUjUd7pPfBHfoEqt` (`deploy/devnet/V5-DEPLOY.md`, before G-main its section "Before G-main"),
so your own wallet works on devnet with no custom RPC: the site's RPC is the stack's relay, which forwards to your
keyed devnet RPC. The live site (`brot.markets/dev0x`, the old program) is not touched. No Surfpool runs.

**Once:** the keyed devnet RPC in its file, as `V5-DEPLOY.md` "The keyed RPC" says (one line, `read -rs`, mode 0600).

**Up** (from PowerShell; your checkout of `v5/integration`, here `~/projects/bt-deploy-v5` as an example):

```powershell
wsl.exe -d BROT --exec bash -lc 'source ~/.cache/brot-setup/env.sh; cd ~/projects/bt-deploy-v5 && bash scripts/e2e-v5/stack.sh up --cluster devnet'
```

It refuses to start, before anything runs, when the URL's file is not yours at mode 0600, when the RPC's genesis hash
is not devnet's (`EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG`), when brot-markets is not deployed at its id on loader
v3, or when its config is not initialized. It prints the RPC's origin only, where the config and
`~/.config/brot/v5-devnet/keys/ADDRESSES.md` disagree, and the **settlement keeper's address**: its key
(`keys/keeper.json`, mode 0600) is made the first time and added to `ADDRESSES.md`; send it a little devnet SOL
(0.1 SOL pays many settlements). The house opener runs with `keys/house-opener.json` and an **empty schedule**: it opens
nothing unless `STACK_HOUSE_SCHEDULE=<file>` names one (each house opening spends its SOL). It takes a few minutes: the
services, then the site's build. Then open **http://localhost:4308** in your Windows browser, your wallet set to
**devnet**. The panel is at `/admin`, for the admin and the three team wallets of `ADDRESSES.md`.

- `bash scripts/e2e-v5/stack.sh status`: the listeners (127.0.0.1, 4300 to 4309 only), the memory, each service's health,
  and the addresses the unit may reach. `bash scripts/e2e-v5/stack.sh down` stops it; it stops itself after 8 hours.
- Every transaction is real devnet: your wallet's, the keeper's settlements (`KEEPER_SETTLE=on`), any house opening.
- Its data and logs: `~/.cache/bt-qa/<run>-devnet/`, never the repository. `app/.next` is this run's build: build the
  site again before using that checkout's `app/.next` for anything else.

**What holds, and what cannot.** One systemd unit, `MemoryMax=3G`, every listener on `127.0.0.1` in the ten ports, the
8-hour limit, `status` and `down` as above. Egress cannot be loopback only, since the stack must reach the RPC: the
unit's filter (`IPAddressDeny=any`) allows `localhost`, the RPC host's addresses as resolved at `up`, and the resolver's
(WSL's `10.255.255.254`), nothing else: no Umami, no Discord, no Hermes, no fonts at run time (the site's build, outside
the unit, fetches its two fonts once, as on the local stack). If the provider moves its host to new addresses mid-run,
calls fail: `down`, then `up`. The filter narrows egress; it is not one destination: a provider behind a CDN shares its
addresses with other sites, and DNS to the resolver stays open. And for as long as it is up, the relay on
`127.0.0.1:4306` spends your RPC key's quota for any page that reaches it, a DNS-rebinding page in your browser included
(a `Host` check on the relay and the API is a follow-up in `services/`): keep the stack down when you are not testing.
The URL never reaches a command line or a log: the indexer, the keepers, the relay and the
ledger read its file themselves (`*_FILE`); the read API, which takes no file, holds it in its environment, readable by
you and root only.

Rehearsed offline only, never on devnet: `SURFPOOL=1 ~/.cache/bt-orch/job.sh start s36e-rehearse bash
scripts/e2e-v5/devnet-rehearse.sh` runs it against a local Surfpool standing in for devnet (`devnet-standin.ts`; the
test-only `STACK_DEVNET_STANDIN=1`, refused against anything but `127.0.0.1`).
