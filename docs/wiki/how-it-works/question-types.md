---
title: Question types
description: The six kinds of question Brot Markets can ask at launch, each with its answer already written on Solana.
image: /img/baked-pointing-side.webp
caption: Baked, pointing at an account. The account is right there.
infobox: Kinds at launch=Six; New kinds=Added after launch; Rule=If the chain can't read it, we don't list it
---

# Question types

> **In one bite:** six kinds of question, each with its answer already written on-chain.

## The six

| Kind | The question | Where the answer lives |
|---|---|---|
| Price | Does an asset touch a price by the deadline? | A Pyth price feed |
| Burn | Does a token's supply fall below a number? | The token's mint |
| Locked liquidity | Is liquidity locked in a Meteora pool? | The pool |
| Stake pool | Does a stake pool reach a size? | The stake pool |
| Validator | Does a validator reach a stake? | The vote account |
| Graduation | Does a token graduate from its bonding curve? | The Meteora curve |

## What is not on the list

Holders, active wallets, TVL, followers, "vibes". Anything the chain can't read in one account, or that anyone can
fake with a few transactions, stays out.

## More kinds

New kinds come after launch, in small batches, once each one has a reader tested on real mainnet accounts.
