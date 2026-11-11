/**
 * Purpose: how often Pyth writes the devnet sponsored price accounts this site reads, in the words every page that
 *          waits for a fresh price uses, kept in one place. Measured 2026-11-05 on the SOL/USD account's writes: every
 *          305 to 325 seconds since 2026-11-04 about 11:00 UTC, every 60 to 66 seconds before (the knowledge base's
 *          earlier reading, knowledge-base/tecnologia/pyth-leitor-de-preco.md). Pyth sets it, not Brot: when it moves
 *          again, this line moves with it.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-05: the demo's opening that waited on Pyth's price)
 */

/** Said after "on devnet Pyth posts a new price". */
export const DEVNET_PRICE_CADENCE = "about every five minutes";
