/**
 * Purpose: the anonymous mode's words (English per L-01; D-m vocabulary: campaign, entry, baker, creator, pot): the
 *          five steps of /private (the fifth, the Zcash exit), what stays hidden and from whom, and the limits said
 *          plainly.
 * Version: 0.2.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
export const PRIVATE = {
  title: "Anonymous mode",
  lead:
    "Enter or open a campaign without showing your main wallet. Your main wallet funds a fresh campaign wallet " +
    "through Cloak, a shielded pool on Solana, so nothing on-chain links the two. The campaign, the pot and the " +
    "proof stay public; who is behind the entry does not.",
  hidden: [
    "Hidden from other bakers, anyone copying them and chain analytics: which main wallet funded the campaign wallet.",
    "Not hidden from Cloak's operator, who sees both ends and may refuse an operation.",
    "Brot holds no key: every key is derived in this tab from one signature of your main wallet.",
  ],
  mainnet:
    "Cloak runs on Solana mainnet only. Brot's campaigns run on devnet today: on devnet the campaign wallet gets test " +
    "SOL from the entry panel's faucet, and on mainnet it enters with the SOL Cloak paid it.",
  open: {
    title: "1. Open your anonymous wallet",
    needMain: "Connect your main wallet first. It signs one message; nothing is sent.",
    sign: "Sign to open",
    signing: "Waiting for your wallet…",
    wallet: (n: number) => `Campaign wallet #${n + 1}`,
    another: "Use another campaign wallet",
    close: "Close anonymous mode",
    oneEach: "One campaign wallet per campaign keeps your campaigns apart from each other too.",
  },
  fund: {
    title: "2. Fund it through Cloak",
    amount: "Amount to shield (SOL)",
    help: "From 0.01 to 0.1 SOL. Above that, Cloak's pool is too small to hide an amount.",
    fee: (fee: string, net: string) => `Cloak's exit fee ${fee} SOL; the campaign wallet receives ${net} SOL.`,
    shield: "Shield from main wallet",
    shielding: "Proving and signing…",
    shielded: "Shielded. Your note is in Cloak's pool.",
    wait:
      "Paying out right away puts the two transactions side by side in time. Waiting an hour or more hides you " +
      "better: this page finds your note again from your wallet's signature.",
    find: "Find my notes in Cloak",
    finding: "Reading Cloak's note index…",
    none: "No unspent note of this wallet in Cloak.",
    payOut: (sol: string) => `Pay ${sol} SOL out to the campaign wallet`,
    paying: "Paying out…",
    paid: "Paid out. The campaign wallet holds it on mainnet.",
  },
  use: {
    title: "3. Use it on Brot",
    body:
      "Connect “Brot anonymous wallet” from the wallet list and enter or open a campaign as usual. Payouts and " +
      "your creator share go to the campaign wallet.",
    connect: "Switch to the anonymous wallet",
    connected: "The anonymous wallet is connected.",
  },
  exit: {
    title: "4. Leave through Cloak",
    body: "The campaign wallet shields its mainnet balance and Cloak pays it out to any address you choose.",
    balance: (sol: string) => `Campaign wallet on mainnet: ${sol} SOL`,
    destination: "Destination address",
    leave: "Leave through Cloak",
    leaving: "Proving and paying out…",
    left: "Done. The destination received it through Cloak.",
  },
  zcash: {
    title: "5. Or leave as shielded ZEC",
    body:
      "The campaign wallet sends its whole mainnet balance to NEAR Intents' 1Click, which swaps it and pays ZEC to " +
      "your shielded Zcash address. On Zcash, the amount and the recipient are encrypted.",
    hidden: [
      "Hidden on Zcash: the amount and your address. On Solana, the transfer leaves from the campaign wallet, not your main one.",
      "Not hidden from 1Click (NEAR Intents), which sees the campaign wallet, the amount and your Zcash address.",
    ],
    address: "Your Zcash unified address (u1…)",
    addressHelp: "From a shielded wallet such as Zashi. A transparent t-address is refused.",
    quote: "Get a quote",
    quoting: "Asking 1Click…",
    quoted: (sol: string, solUsd: string, zec: string, zecUsd: string, seconds: number) =>
      `You send ${sol} SOL (US$ ${solUsd}) and receive about ${zec} ZEC (US$ ${zecUsd}), in about ` +
      `${Math.ceil(seconds / 60)} min after the transfer lands.`,
    send: (sol: string) => `Send ${sol} SOL to 1Click`,
    sending: "Sending and confirming…",
    sent: "Sent. You may close this tab: the ZEC arrives anyway.",
    states: {
      PENDING_DEPOSIT: "Waiting for 1Click to see the transfer…",
      KNOWN_DEPOSIT_TX: "1Click saw the transfer…",
      INCOMPLETE_DEPOSIT: "1Click received less than quoted; it will refund the campaign wallet.",
      PROCESSING: "Swapping into ZEC…",
      SUCCESS: "Done. The ZEC was sent to your shielded address.",
      REFUNDED: "1Click refunded the SOL to the campaign wallet.",
      FAILED: "The swap failed; 1Click refunds the campaign wallet.",
    },
    deposit: "Transfer to 1Click on Solscan",
    zcashTx: "Zcash transaction",
  },
  tx: (label: string) => `${label} on Solscan`,
  invalidAddress: "Not a Solana address",
  invalidAmount: "Type an amount from 0.01 to 0.1 SOL",
} as const;
