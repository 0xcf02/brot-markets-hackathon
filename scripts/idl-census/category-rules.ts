// Purpose: the IDL census's category rules: Solana's core programs by exact name, then word lists matched as whole
//          snake_case segments of a program's name, instructions and account types, in an order that matters (a perp
//          exchange also lends, a launchpad also swaps). Read by categorize.ts; the words are a guess at a category,
//          never a fact about what a program does.
// Version: 0.0.1
// Sprint:  none (research, 2026-11-15: the founder's catalogue of programs and questions)

export type Category = { key: string; title: string };

/** Solana's own programs and the token programs, by their exact name ("solana-program/token" counts). */
export const CORE =
  /^(?:solana_(?:program|foundation)_|p_token_spl_)?(?:system|token|token_2022|spl_token|associated_token(?:_account)?|memo|spl_memo|address_lookup_table|program_metadata|bpf_loader(?:_deprecated|_upgradeable)?|loader_v4|stake|vote|config|feature_gate|compute_budget|name_service|token_metadata|token_acl(?:_gate)?)$/;

/** A word list matched as whole snake_case segments: "borrow" finds "borrow_obligation_liquidity", not "borrower".
 *  Longest words first, so the reason says "swap_v2" rather than its prefix "swap". */
const words = (pattern: string) => {
  const longestFirst = pattern.split("|").sort((a, b) => b.length - a.length);
  return new RegExp(`(?:^|[ _])(?:${longestFirst.join("|")})(?=$|[ _])`);
};
export type Rule = Category & { all: RegExp[]; none?: RegExp; nameOnly?: boolean };
const rule = (key: string, title: string, ...all: string[]): Rule => ({ key, title, all: all.map(words) });
/** A rule read on the program's name alone, before any rule on its contents: Pyth's receiver mentions Wormhole. */
const byName = (base: Rule): Rule => ({ ...base, nameOnly: true });
/** A rule that steps aside when the program's name holds any of these words (a launchpad's own AMM is an AMM). */
const unless = (base: Rule, pattern: string): Rule => ({ ...base, none: words(pattern) });

const SWAPS = "swap|swap_v2|swap2|swap_exact_in|swap_exact_out|swap_base_input|swap_base_output|execute_swap";
const ROUTERS = "Swap routers, aggregators and arbitrage";
const ORACLES = "Oracles, price feeds and randomness";
const GOVERNANCE = "Governance, DAOs and multisigs";
const VESTING = "Vesting, locks and payment streams";

// Order matters: a perpetual exchange also deposits and withdraws, a launchpad also swaps, a prediction market may
// hold an AMM. The narrow, telling words come first; the generic ones (rewards, payments, agents) last.
export const RULES: Rule[] = [
  byName(rule("oracles", ORACLES, "pyth|switchboard|oracle|oracles|price_feed|vrf")),
  byName(rule("governance", GOVERNANCE, "squads|squads_multisig|multisig|governance|spl_governance|realms")),
  byName(rule("vesting", VESTING, "streamflow|vesting|locker|token_lock|lp_lock|lock")),
  rule(
    "validators",
    "Validators, MEV and tips",
    "copy_vote_account|copy_tip_distribution_account|tip_distribution|tip_distribution_account|claim_mev|priority_fee_distribution|tip_router|validator_history|steward",
  ),
  rule(
    "perps",
    "Perpetuals and leveraged trading",
    "perp|perps|perpetual|perpetuals|place_perp_order|perp_market|perp_position|funding_rate|update_funding_rate|open_interest|leverage",
  ),
  rule(
    "lending",
    "Lending and borrowing",
    "borrow|obligation",
    "repay|liquidate|liquidation|obligation|reserve|lend|lending",
  ),
  rule(
    "bridges",
    "Bridges, intents and cross-chain messaging",
    "lz_receive|post_vaa|bridge|bridged|wormhole|ntt|cctp|deposit_for_burn|receive_message|release_inbound|cross_chain|oft|vaa|ccip|ccip_send|rmn|offramp|onramp|prover|flash_fulfill|intent_chainer|across|plan_across_v5|submit_headers|deliver_usdc",
  ),
  rule(
    "privacy",
    "Privacy pools and zero-knowledge",
    "privacy|privacy_pool|shielded|shielded_pool|nullifier|nullifiers|mixer|groth16|zk|confidential|stealth",
  ),
  unless(
    rule(
      "launchpad",
      "Launchpads and bonding curves",
      "bonding_curve|launch|launchpad|graduate|graduation|presale|fair_launch|create_launch|token_launch|virtual_pool",
      "buy|sell|swap|graduate|migrate|create_launch|contribute|claim_tokens|purchase|launch|presale",
    ),
    "amm|cpmm|clmm|dlmm|swap",
  ),
  rule(
    "prediction",
    "Prediction markets, betting, lotteries and contests",
    "bet|bets|wager|wagers|prediction|predictions|predict|lottery|lotto|raffle|raffles|jackpot|coinflip|coin_flip|dice|roulette|sweepstake|bolao|parlay|outcome|outcomes|betting|sportsbook|contest|contests|competition|competitions|draw_winner|buy_ticket|fight|rps",
  ),
  rule(
    "options",
    "Options and structured products",
    "options|option_market|options_market|exercise|exercise_option|call_option|put_option|strike_price|structured",
  ),
  rule(
    "games",
    "Games",
    "game|games|gaming|player|players|battle|battles|quest|quests|character|characters|arena|tournament|tournaments|guild|guilds|monster|monsters|hero|heroes|level_up|craft|crafting|gacha|loot|planet|fleet|starbase",
  ),
  rule(
    "dex-concentrated",
    "Concentrated-liquidity pools (CLMM, DLMM)",
    "tick|ticks|tick_array|bin|bins|bin_array|clmm|dlmm|whirlpool|whirlpools|concentrated|lb_pair",
    SWAPS,
  ),
  rule(
    "dex-orderbook",
    "Order books",
    "place_order|cancel_order|new_order|place_take_order|consume_events|match_orders|settle_funds|order_book|orderbook|place_orders|cancel_all_orders|limit_order|place_limit_order",
  ),
  rule(
    "dex-amm",
    "AMM pools",
    `${SWAPS}|amm|cpmm|cp_swap|stable_swap`,
    "pool|pools|add_liquidity|remove_liquidity|create_pool|initialize_pool|amm|liquidity|pool_state|lp",
  ),
  rule(
    "dex-router",
    ROUTERS,
    `route|shared_accounts_route|exact_out_route|route_with_token_ledger|aggregator|multi_swap|swap_route|multi_hop_swap|arb|arbitrage|arb_execute|execute_arbitrage|router|meteora_swap|${SWAPS}`,
  ),
  rule(
    "liquid-staking",
    "SOL stake pools and liquid staking",
    "stake_pool|liquid_staking|lst|deposit_stake|withdraw_stake|marinade|sanctum|unstake_ticket|delayed_unstake|liquid_unstake|validator_list|restake|restaking|lrt",
  ),
  rule(
    "fee-sharing",
    "Fee sharing and revenue routing",
    "fee_share|fee_sharing|fees_share|distribute_fees|distribute_platform_fees|claim_creator_fees|claim_fees|collect_fees|creator_claim|holder_claim|take_native|take_token|claim_partner_fee|claim_protocol_fee|split_fees|fee_controller|fee_distributor|revenue|revenue_share|process_trade_fees",
  ),
  rule(
    "vaults",
    "Vaults and yield",
    "vault|vaults|strategy|strategies|yield|earn|invest|rebalance|allocation|allocator|shares",
    "deposit|withdraw|redeem|request_withdraw|mint_shares|invest|harvest|rebalance|deposit_reserve",
  ),
  rule("token-staking", "Token staking and rewards", "stake|staking|unstake|staker|stakers|stake_entry|staking_pool"),
  rule(
    "oracles",
    ORACLES,
    "oracle|oracles|update_price|post_update|post_price|price_feed|submit_price|write_price|set_price|update_prices|price_update|feed|feeds|randomness|vrf|entropy",
  ),
  rule(
    "vesting",
    VESTING,
    "vest|vesting|vested|lock|locker|locks|unlock|lockup|stream|streams|cliff|timelock|release_schedule|unlock_schedule",
  ),
  rule(
    "governance",
    GOVERNANCE,
    "proposal|proposals|vote|votes|voting|governance|dao|daos|multisig|council|realm|ballot|squads|governor|veto|execute_transaction|buffered_transaction|signatures",
  ),
  rule(
    "nft",
    "NFTs, collectibles and marketplaces",
    "nft|nfts|collection|collections|edition|editions|candy_machine|candy_guard|bubblegum|cnft|compressed|mint_nft|listing|listings|auction|auctions|bid|bids|marketplace|royalty|royalties|inscription|inscriptions",
  ),
  rule(
    "rewards",
    "Airdrops, points and referrals",
    "airdrop|airdrops|distributor|merkle|merkle_root|points|referral|referrals|referrer|rewards|reward|claim_reward|claim_rewards|cashback|drop",
  ),
  rule(
    "stable-rwa",
    "Stablecoins, real-world assets and securities",
    "stablecoin|stable|cdp|peg|rwa|treasury_bill|bond|bonds|tbill|mint_stable|redeem_stable|share_class|cap_table|stakeholder|fundraising|issuance|regulated|regulated_issue|securities|equity|dvp|otc|otc_issuance",
  ),
  rule(
    "token-tools",
    "Token tools: hooks, mints, burns and wrappers",
    "transfer_hook|before_transfer|initialize_extra_account_meta_list|buy_and_burn|execute_buy_and_burn|burn|burns|deflate|daily_deflate|wrap|unwrap|wrapper|initialize_wrapper|mint_tokens|initialize_token|token_mint|token_manager|token_controller|freeze|thaw|create_token",
  ),
  rule(
    "payments",
    "Payments, commerce and escrow",
    "payment|payments|pay|invoice|invoices|subscription|subscriptions|payroll|merchant|checkout|tip|tips|donation|donations|donate|remittance|escrow|escrows|settlement|payout|payouts|gateway|product|products|store|stores|make_purchase|gift_card|redeem_gift_card",
  ),
  rule(
    "identity",
    "Identity, registries, access and social",
    "profile|profiles|post|posts|follow|identity|attestation|attestations|attest|reputation|credential|credentials|domain|domains|name_record|did|kyc|badge|badges|soulbound|username|handle|whitelist|allowlist|access|registry|register|membership|session|certificate",
  ),
  rule(
    "ai-agents",
    "AI agents and task markets",
    "agent|agents|inference|ai|llm|model|models|task|tasks|job|jobs|bounty|bounties|worker|workers",
  ),
  rule(
    "depin",
    "DePIN, compute and execution layers",
    "device|devices|hotspot|hotspots|node|nodes|sensor|sensors|depin|bandwidth|compute|storage|witness|miner|miners|mining|delegate|undelegate|commit_state|ephemeral",
  ),
  rule(
    "demo",
    "Tests, demos and utilities",
    "increment|decrement|ping|noop|counter|hello|hello_world|greet|log|check_slot|transfer_all_tokens|transfer_all_and_close|sweep|batch_sweep|recover_sol|rescue|utils|util|verify_proof",
  ),
];
export const CORE_CATEGORY: Category = { key: "infra", title: "Solana's core and token programs" };
export const OTHER: Category = { key: "other", title: "Not placed by the rules" };
