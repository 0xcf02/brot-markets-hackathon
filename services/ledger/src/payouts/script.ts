/**
 * Purpose: the signing file of a transfer program (Sprint 31), the referral's (services/indexer/src/referral/script.ts)
 *          with the program's own memo prefix and the weekly funding's guard: a person runs it ONCE where the operations
 *          wallet can sign (a keypair file or a Ledger), never on the server. Bash and the Solana CLI only, one
 *          `solana transfer --with-memo <prefix>:<batch>:<n>` per line. It refuses another cluster (the genesis hash read
 *          at prepare), another signer, and a wallet that does not hold what the batch needs (the multisig's funding has
 *          not landed); the RPC URL comes from a file (RPC_URL_FILE) or the environment and reaches the CLI only through
 *          a private temporary config, never a command line. Before each line it looks for that line's memo in the
 *          wallet's recent history and skips a line already there; it goes on past a line that fails and ends by listing
 *          the failed lines. It keeps no local record: what was paid is only what the chain shows, which `record` reads.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import type { Plan } from "./plan";
import { solOf } from "./programs";

export const scriptName = (plan: Plan) => `${plan.program.name}-batch-${plan.batch}.sh`;

/** What to do after any stop or failure: never run the file again. */
export const afterAStop = (plan: Plan) =>
  `do not run it again: wait 2 minutes (a blockhash expires and the chain finalizes), then on the server run ` +
  `record --program ${plan.program.name}, then record --cancel ${plan.batch} (what did not land is owed again), then ` +
  `prepare a new batch`;

/** The signing file: Bash, one guarded `solana transfer` per line to pay. */
export function signingScript(plan: Plan): string {
  const p = plan.program;
  return [
    "#!/usr/bin/env bash",
    `# Brot Markets: ${p.name} payouts, batch ${plan.batch}: ${plan.send.length} transfer(s), ${solOf(plan.total)} SOL,`,
    `# from the operations wallet ${plan.payer} on the cluster whose genesis hash is ${plan.genesis}.`,
    `# From the statement ${plan.statement}, as of slot ${plan.asOfSlot}. Run it ONCE, where the operations wallet can sign`,
    "# (a keypair file, or a Ledger), never on the server; the RPC URL from a file, never typed inline:",
    `#   SIGNER=usb://ledger RPC_URL_FILE=<file holding the RPC URL> bash ${scriptName(plan)}`,
    `# It refuses to start while the wallet holds less than ${plan.needed} lamports (the multisig's funding, memo`,
    `# ${plan.funding.memo}). After ANY stop or failure, ${afterAStop(plan)}.`,
    "set -uo pipefail",
    `BATCH=${plan.batch}`,
    `OPS=${plan.payer}`,
    `GENESIS=${plan.genesis}`,
    `NEEDED=${plan.needed}`,
    ': "${SIGNER:?set SIGNER to the operations wallet: a keypair file, or usb://ledger}"',
    'if [ -n "${RPC_URL_FILE:-}" ]; then RPC_URL="$(tr -d "[:space:]" < "$RPC_URL_FILE")"; fi',
    ': "${RPC_URL:?set RPC_URL_FILE to a file holding the cluster RPC URL}"',
    'TMP="$(mktemp -d)"',
    'CFG="$TMP/cli.yml"',
    'trap \'rm -f "$CFG"; rmdir "$TMP"\' EXIT',
    `case "$RPC_URL$SIGNER" in *"'"*) echo "a single quote in RPC_URL or SIGNER is not supported" >&2; exit 1;; esac`,
    `( umask 077; printf "json_rpc_url: '%s'\\nwebsocket_url: ''\\nkeypair_path: '%s'\\ncommitment: confirmed\\n" \\`,
    '  "$RPC_URL" "$SIGNER" > "$CFG" )',
    "unset RPC_URL",
    '[ "$(solana genesis-hash -C "$CFG")" = "$GENESIS" ] || {',
    '  echo "the RPC is not the cluster this batch was prepared on (genesis $GENESIS): nothing sent" >&2; exit 1; }',
    '[ "$(solana address -C "$CFG" --keypair "$SIGNER")" = "$OPS" ] || {',
    '  echo "SIGNER is not the operations wallet $OPS: nothing sent" >&2; exit 1; }',
    'HELD="$(solana balance -C "$CFG" "$OPS" --lamports | cut -d" " -f1)"',
    'case "$HELD" in ""|*[!0-9]*) echo "the balance could not be read: nothing sent" >&2; exit 1;; esac',
    '[ "$HELD" -ge "$NEEDED" ] || {',
    `  echo "the wallet holds $HELD lamports, the batch needs $NEEDED: wait for the funding (${plan.funding.memo})" >&2; exit 1; }`,
    "FAILED=()",
    "send() {",
    `  local memo="${p.memoPrefix}:$BATCH:$1" history`,
    '  if ! history="$(solana transaction-history -C "$CFG" "$OPS" --limit 1000 --verbose --output json-compact 2>/dev/null)"',
    '  then FAILED+=("$1 $2 $3 (the history could not be read, so it was not sent)"); return; fi',
    '  case "$history" in *"$memo\\""*|*"$memo;"*) echo "line $1: already on-chain, not sent again"; return;; esac',
    '  solana transfer -C "$CFG" --keypair "$SIGNER" --from "$SIGNER" --fee-payer "$SIGNER" \\',
    '    --allow-unfunded-recipient --with-memo "$memo" "$2" "$3" || FAILED+=("$1 $2 $3")',
    "}",
    ...plan.send.map((l) => `send ${l.idx} ${l.wallet} ${solOf(l.amount)}`),
    'if [ "${#FAILED[@]}" -gt 0 ]; then',
    '  printf "Lines not sent, or not confirmed (one may still land):\\n" >&2',
    "  printf '  %s\\n' \"${FAILED[@]}\" >&2",
    `  echo "This batch stopped short: ${afterAStop(plan)}." >&2`,
    "  exit 1",
    "fi",
    `echo "Every line was sent. In 2 minutes, on the server: record --program ${p.name}."`,
    "",
  ].join("\n");
}
