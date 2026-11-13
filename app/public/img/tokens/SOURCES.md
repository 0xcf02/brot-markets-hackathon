# The Pyth feeds' logos

The pictures beside a Pyth feed on the site (the asset tiles of /open, the token search). A feed names no mint, so the
icon service has nothing to read for it; these files are ours, served from the site's own origin. Each was
downloaded once on 2026-11-12 and redrawn to 64 x 64 PNG in a headless Chromium (centred square, nothing else
changed), so no SVG and none of the original file's metadata is served. `app/features/tokens/feed-icons.ts` lists
them; a ticker without a file keeps the letter disc. Two were redrawn on 2026-11-13 (Ronaldo: the ETH logo was cut and
FARTCOIN's unreadable): `eth.png` from the same download, the whole logo 42 px tall on the old file's light disc
(`#ECEFF4`) instead of a centred square that cut its lower half; `fartcoin.png` from CoinGecko's logo, resized whole.

The mainnet mint of each Solana token was checked by its own on-chain symbol before its metadata was read (public
mainnet RPC). "Metadata image" is the `image` of the JSON the mint's metadata `uri` names, as its issuer wrote it.

| File | Asset | Source | SHA-256 of the download |
|---|---|---|---|
| `bonk.png` | BONK (`DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`) | metadata image, `https://arweave.net/hQiPZOsRZXGXBJd_82PhVdlM_hACsT_q6wqwf5cSY7I` | `498ca3589dbe075f0cfed24f7e7a31ba868079ad98e3e25813893eaa99092c31` |
| `wif.png` | WIF (`EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm`) | metadata image, IPFS `bafkreibk3covs5ltyqxa272uodhculbr6kea6betidfwy3ajsav2vjzyum` | `2ad89d597573c42e0d7f5470ce2a2c31f2880f049340cb6c6c09902baaa738a3` |
| `fartcoin.png` | FARTCOIN (`9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump`, the mint CoinGecko lists for `fartcoin` on Solana) | CoinGecko, `coin-images.coingecko.com/coins/images/50891/large/fart.jpg` (250 x 250), 2026-11-13; the metadata image (IPFS `QmQr3Fz4h1etNsF7oLGMRHiCzhB5y9a7GjyodnF7zLHK1g`, a screenshot of text) read as a smudge at 30 px | `bdbe282097b8142c522a79a59940cd061774bb01e960c13849fe17f668eb4b36` |
| `pump.png` | PUMP (`pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn`, Token-2022) | metadata image, IPFS `bafkreibyb3hcn7gglvdqpmklfev3fut3eqv3kje54l3to3xzxxbgpt5wjm` | `380ece26fcc65d4707b14b292bb2d27b242bb5249de2f7376ef9bdc267cfb64b` |
| `jup.png` | JUP (`JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`) | metadata image, `https://static.jup.ag/jup/icon.png` | `5f460c59d968c0af5a4dee3e19c5e51f0298f15ae3fac907e9e4c0904bec7506` |
| `jlp.png` | JLP (`27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4`) | metadata image, `https://static.jup.ag/jlp/icon.png` | `7df599a8066a482b7ab4ab721c8f082910416f8eb152a9513d9b9d9d07966d4d` |
| `pyth.png` | PYTH (`HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3`) | metadata image, `https://pyth.network/token.svg` | `f3c88fd9f75cc92e361dba733d133ef55072a63d70d3bbcb37ed7b8242cdba64` |
| `jitosol.png` | JITOSOL (`J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn`) | metadata image, `https://storage.googleapis.com/token-metadata/JitoSOL-256.png` | `e20ee15a9582c62d2257b5fe306e3619ba2d14d745341dbc6498f14429bd9730` |
| `inf.png` | INF (`5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm`) | metadata image, `https://arweave.net/CtPUchyfybiHymdCNAA_cDkPZ7p0xZDLmBYvHWOsAkE` | `abceaf7515bbdc1223eac9ef4350b77b86e5c6303e0e09d7cf6c79b1c9eac6e1` |
| `sol.png` | SOL (wrapped SOL, `So11111111111111111111111111111111111111112`; no metadata uri) | Solana Labs token list (Apache-2.0), `assets/mainnet/So111…112/logo.png` | `943c48e760ec717f55363835067d501ff4bd6825a29732a18955e141ba536602` |
| `usdc.png` | USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`; no metadata uri) | Solana Labs token list, `assets/mainnet/EPjF…Dt1v/logo.png` | `6d14601d0b1109046e366592b8c0f256ffb075f69180b65dddd97ae665d49f9e` |
| `usdt.png` | USDT (`Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB`; no metadata uri) | Solana Labs token list, `assets/mainnet/Es9v…NYB/logo.svg` | `ebe5e8004bc8a9e681f3208c5f838abd5536ed8e4eae243486a430ba70a90ab1` |
| `msol.png` | mSOL (`mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So`; no metadata uri) | Solana Labs token list, `assets/mainnet/mSoL…7So/logo.png` | `ba4d12c86b66832be40c0954adc4b20e87fcff49e264e111d335990fbab2eacf` |
| `wbtc.png` | WBTC (Portal's, `3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh`; no metadata uri) | Solana Labs token list, `assets/mainnet/3NZ9…qmJh/logo.png` | `4b2b394a8a1a3e370969a74e9d2cc0cd04f336f40ce726f682609eb0577bf3ad` |
| `btc.png` | Bitcoin | Wikimedia Commons, `File:Bitcoin.svg`, public domain | `b014fc93884b416f1ba5d95968a671700707d874b9353327b7c857d427893c6c` |
| `eth.png` | Ether | Wikimedia Commons, `File:Ethereum_logo_2014.svg`, by the Ethereum Foundation, CC BY 3.0; drawn whole on a light disc (2026-11-13) | `b82ba9770dd9544ecfff3994ac18138ed80fdb5f9103053a87312d4c876f8532` |
| `xau.png` | Gold | drawn for Brot (a gold bar on a dark disc), 2026-11-12 | `8894bd162e8184ef0685003843229cf868fcf8efe28780071a8192528d80811d` |

The Solana Labs token list is `github.com/solana-labs/token-list` (archived; each logo was sent by its issuer).

Not drawn: sSOL (Solayer's metadata host answers a browser check, not the file) and every mainnet-only feed of the
token search without a file here. The logos are their owners' marks, shown only to name the asset whose price the
campaign reads.
