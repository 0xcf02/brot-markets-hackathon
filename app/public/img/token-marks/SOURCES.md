# The feeds' logos, large (the card's mark)

The logo a campaign card draws large and faint at its right edge when it asks about a Pyth feed's asset (Ronaldo,
2026-11-13: the token's mark, "in a larger size so it is neither pixelated nor blurred";
`app/features/campaigns/card-mark.tsx`). The 64 px files of `../tokens/` stay the small pictures (the /open tiles, the
token search, a row's picture, the pot's coin); these are the same assets at 384 x 384, enough for the mark's 180 CSS
px on a 2x screen. Each was drawn on 2026-11-13 in a headless Chromium as `../tokens/` was: a raster cropped to its
centred square and resized whole, a vector drawn at 384 px, ETH whole on the light disc (`#ECEFF4`) its small file uses;
saved as WebP (quality 0.92), so no SVG and none of the original file's metadata is served.
`app/features/tokens/feed-icons.ts` (`feedMarkUrl`) names them; every ticker of `FEED_ICONS` has one.

Where the source is the same download as `../tokens/SOURCES.md`, its hash is the same. Three are new, because the small
file's own source has no large picture: USDC (Circle's own token logo, a vector; the small file is the Solana Labs
token list's, 181 px), WBTC (a vector; the small file is Portal's 120 px picture) and JLP (Jupiter publishes its JLP
icon at 64 px only, `static.jup.ag/jlp/icon.png`; CoinGecko's 250 px picture is the Jupiter globe without the "LP").

| File | Asset | Source | Size of the source | SHA-256 of the download |
|---|---|---|---|---|
| `bonk.webp` | BONK | metadata image, `https://arweave.net/hQiPZOsRZXGXBJd_82PhVdlM_hACsT_q6wqwf5cSY7I` | 640 x 640 JPEG | `498ca3589dbe075f0cfed24f7e7a31ba868079ad98e3e25813893eaa99092c31` |
| `btc.webp` | Bitcoin | Wikimedia Commons, `File:Bitcoin.svg`, public domain | vector | `b014fc93884b416f1ba5d95968a671700707d874b9353327b7c857d427893c6c` |
| `eth.webp` | Ether | Wikimedia Commons, `File:Ethereum_logo_2014.svg`, by the Ethereum Foundation, CC BY 3.0; drawn whole on a light disc | vector | `b82ba9770dd9544ecfff3994ac18138ed80fdb5f9103053a87312d4c876f8532` |
| `fartcoin.webp` | FARTCOIN | CoinGecko, `coin-images.coingecko.com/coins/images/50891/large/fart.jpg` | 250 x 250 JPEG | `bdbe282097b8142c522a79a59940cd061774bb01e960c13849fe17f668eb4b36` |
| `inf.webp` | INF | metadata image, `https://arweave.net/CtPUchyfybiHymdCNAA_cDkPZ7p0xZDLmBYvHWOsAkE` | 800 x 800 PNG | `abceaf7515bbdc1223eac9ef4350b77b86e5c6303e0e09d7cf6c79b1c9eac6e1` |
| `jitosol.webp` | JITOSOL | metadata image, `https://storage.googleapis.com/token-metadata/JitoSOL-256.png` | 256 x 256 PNG | `e20ee15a9582c62d2257b5fe306e3619ba2d14d745341dbc6498f14429bd9730` |
| `jlp.webp` | JLP (`27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4`, the Solana mint CoinGecko lists for `jupiter-perpetuals-liquidity-provider-token`) | CoinGecko, `coin-images.coingecko.com/coins/images/33094/large/jlp.png`, 2026-11-13 | 250 x 250 PNG | `96d3329b512d14eeba2cabbbf310ac20f37567cec9aee0e6e26c0315abfc5bf2` |
| `jup.webp` | JUP | metadata image, `https://static.jup.ag/jup/icon.png` | 256 x 256 PNG | `5f460c59d968c0af5a4dee3e19c5e51f0298f15ae3fac907e9e4c0904bec7506` |
| `msol.webp` | mSOL | Solana Labs token list, `assets/mainnet/mSoL…7So/logo.png` | 450 x 450 PNG | `ba4d12c86b66832be40c0954adc4b20e87fcff49e264e111d335990fbab2eacf` |
| `pump.webp` | PUMP | metadata image, IPFS `bafkreibyb3hcn7gglvdqpmklfev3fut3eqv3kje54l3to3xzxxbgpt5wjm` | 700 x 701 PNG | `380ece26fcc65d4707b14b292bb2d27b242bb5249de2f7376ef9bdc267cfb64b` |
| `pyth.webp` | PYTH | metadata image, `https://pyth.network/token.svg` | vector | `f3c88fd9f75cc92e361dba733d133ef55072a63d70d3bbcb37ed7b8242cdba64` |
| `sol.webp` | SOL | Solana Labs token list (Apache-2.0), `assets/mainnet/So111…112/logo.png` | 512 x 512 PNG | `943c48e760ec717f55363835067d501ff4bd6825a29732a18955e141ba536602` |
| `usdc.webp` | USDC | Circle's press kit, `USDC Token.svg` of `6778953.fs1.hubspotusercontent-na1.net/hubfs/6778953/Pressroom/brandkit/logo-downloads/usdc.zip` (linked from `circle.com/pressroom`; the zip's SHA-256 is `538ce962b272760340db1ff53e8a26ce28f22a573fcd4bc9681f0fd44e1dfa82`), 2026-11-13 | vector | `fe4f9d5f34ef4ebeb5d80e1f5ff63dcaf5a0d5495f4adf206e4c3011d1f5c57d` |
| `usdt.webp` | USDT | Solana Labs token list, `assets/mainnet/Es9v…NYB/logo.svg` | vector | `ebe5e8004bc8a9e681f3208c5f838abd5536ed8e4eae243486a430ba70a90ab1` |
| `wbtc.webp` | WBTC | `github.com/spothq/cryptocurrency-icons`, `svg/color/wbtc.svg` (CC0 1.0), 2026-11-13 | vector | `3a57d25e32ace908c7a33d8ca3e30b8f6eda95eff2604799c504a4509bd657f5` |
| `wif.webp` | WIF | metadata image, IPFS `bafkreibk3covs5ltyqxa272uodhculbr6kea6betidfwy3ajsav2vjzyum` | 1125 x 1117 JPEG | `2ad89d597573c42e0d7f5470ce2a2c31f2880f049340cb6c6c09902baaa738a3` |
| `xau.webp` | Gold | drawn for Brot (a gold bar on a dark disc), 2026-11-12 | vector | `8894bd162e8184ef0685003843229cf868fcf8efe28780071a8192528d80811d` |

Circle's logo guidelines (`circle.com/pressroom`) ask that its assets not be altered, stretched or modified, and set a
minimum digital size (32 px tall for the token logo). The mark shows the logo faint and cut by the card's edge: read
those rules again before this reaches mainnet, as for every logo here, which are their owners' marks, shown only to name
the asset whose price the campaign reads.
