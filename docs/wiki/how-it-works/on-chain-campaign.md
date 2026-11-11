---
title: On-chain campaign
description: An on-chain campaign is a YES or NO question about something Solana can measure, with a pot in SOL and a deadline.
image: /img/baked-rocket.webp
caption: A campaign at launch. Baked is fine. Probably.
infobox: Answer=YES or NO; Answered by=[The chain](the-chain.md); Pot=One per campaign, in SOL; Opened by=A [creator](../people/creator.md); Joined by=[Bakers](../people/baker.md)
---

# On-chain campaign

> **In one bite:** a question, a pot, a deadline, and an account on Solana that already knows the answer.

An **on-chain campaign** is the only thing Brot Markets sells. It has four parts:

1. **A question** the chain can answer with YES or NO. "Does this token's supply fall below 900M by November 30?"
2. **An account** on Solana that holds the answer: the mint, the pool, the price feed, the validator.
3. **A deadline.**
4. **A pot** in SOL, with a YES side and a NO side.

## Life of a campaign

**Open.** A [creator](../people/creator.md) picks one of the [question types](question-types.md), the account and
the deadline, and pays the tier. Most of the tier goes into the pot as a prize.

**Joining.** [Bakers](../people/baker.md) join YES or NO with SOL. Entries close before the answer can be known, so
nobody joins after peeking.

**Resolved.** After the deadline, anyone can ask the program to read the account. It records YES, NO, or void.

**Review.** A short window in which the team can only confirm the result or void the campaign. Confirm or void.
Never flip.

**Paid.** The winning side splits the pot. A void refunds everyone.

## What a campaign is not

Not a poll. Not a vote. Not a "trust me bro, it happened". If the chain can't read it, it isn't a campaign.
