/**
 * Purpose: the anonymous campaign wallet as one more wallet in the site's list, so entering, opening a campaign,
 *          "Receive" and the payouts work with it unchanged: the pages call `sendTransaction` on whichever wallet is
 *          connected. It signs in the page with the seed of the open anonymous session (session.ts, keys.ts); with no
 *          session it shows as not detected and its link leads to /private, where the session is opened. It never
 *          imports Cloak: the pages that sign entries load no code from outside (BP v0.0.2 P4 §5.1).
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
import {
  BaseSignerWalletAdapter,
  WalletNotReadyError,
  WalletReadyState,
  isVersionedTransaction,
  type TransactionOrVersionedTransaction,
  type WalletName,
} from "@solana/wallet-adapter-base";
import { Keypair, type PublicKey, type TransactionVersion } from "@solana/web3.js";

import { BASE_PATH } from "@/lib/base-path";

import { campaignWalletSeed } from "./keys";
import { SESSION_EVENT, readSession } from "./session";

export const CampaignWalletName = "Brot anonymous wallet" as WalletName<"Brot anonymous wallet">;

// A mask in the brand's orange, inline: the CSP allows data: images and nothing from outside.
const ICON =
  "data:image/svg+xml;base64," +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#F28C28"/>' +
      '<path d="M6 13c3-3 7-3 10 0 3-3 7-3 10 0-1 6-5 8-10 5-5 3-9 1-10-5z" fill="#1A1206"/></svg>',
  );

/** The keypair of the open session's campaign wallet, or null when no session is open in this tab. */
export async function sessionKeypair(): Promise<Keypair | null> {
  const session = readSession();
  if (!session) return null;
  return Keypair.fromSeed(await campaignWalletSeed(session.master, session.index));
}

export class CampaignWalletAdapter extends BaseSignerWalletAdapter {
  name = CampaignWalletName;
  url = `${BASE_PATH}/private`;
  icon = ICON;
  readonly supportedTransactionVersions: ReadonlySet<TransactionVersion> = new Set(["legacy", 0]);

  private keypair: Keypair | null = null;
  private busy = false;
  private state: WalletReadyState =
    typeof window === "undefined" ? WalletReadyState.Unsupported : WalletReadyState.NotDetected;

  constructor() {
    super();
    if (typeof window === "undefined") return;
    const follow = () => {
      const next = readSession() ? WalletReadyState.Loadable : WalletReadyState.NotDetected;
      if (next !== this.state) {
        this.state = next;
        this.emit("readyStateChange", next);
      }
      // A closed session, or another campaign wallet chosen on /private, disconnects the one in use.
      if (this.keypair) void this.disconnect();
    };
    this.state = readSession() ? WalletReadyState.Loadable : WalletReadyState.NotDetected;
    window.addEventListener(SESSION_EVENT, follow);
  }

  get publicKey(): PublicKey | null {
    return this.keypair?.publicKey ?? null;
  }

  get connecting() {
    return this.busy;
  }

  get readyState() {
    return this.state;
  }

  async connect() {
    if (this.connected || this.busy) return;
    this.busy = true;
    try {
      const keypair = await sessionKeypair();
      if (!keypair) throw new WalletNotReadyError("Open the anonymous mode on /private first");
      this.keypair = keypair;
      this.emit("connect", keypair.publicKey);
    } catch (error) {
      this.emit("error", error as WalletNotReadyError);
      throw error;
    } finally {
      this.busy = false;
    }
  }

  async disconnect() {
    if (!this.keypair) return;
    this.keypair = null;
    this.emit("disconnect");
  }

  async signTransaction<T extends TransactionOrVersionedTransaction<this["supportedTransactionVersions"]>>(
    transaction: T,
  ): Promise<T> {
    const keypair = this.keypair;
    if (!keypair) throw new WalletNotReadyError("The anonymous wallet is not connected");
    if (isVersionedTransaction(transaction)) transaction.sign([keypair]);
    else transaction.partialSign(keypair);
    return transaction;
  }
}
