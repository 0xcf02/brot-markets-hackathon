/**
 * Purpose: the v5 pass's injected wallet (Sprint 36 lane s36b), test-only and never in `app/`: a Wallet Standard wallet
 *          ("QA Test Wallet") registered by an init script before the site's own scripts run, the way an extension
 *          registers itself, with the features the site calls: connect, disconnect, events, signMessage (the Crumbs and
 *          the panel's sign-in), signTransaction (the co-signing page) and signAndSendTransaction (every other act). No
 *          key is in the page: each call hands its exact bytes to the test process (`window.__qaWallet`), which signs
 *          with the run's local key and, for signAndSend, sends to the local surfnet (wallet-side.ts).
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */

/** Serialised by Playwright into the page: it may use only its argument and the page's globals. */
export function injectWallet(first: { address: string; publicKey: number[] }) {
  type Listener = (properties: { accounts: unknown[] }) => void;
  // The last key the test process chose (a later init script sets it again before this one's events fire).
  let account: { address: string; publicKey: Uint8Array; chains: string[]; features: string[] } | null = null;
  const current = () => {
    if (account) return account;
    const arg = (window as unknown as { __qaAccount?: typeof first }).__qaAccount ?? first;
    account = {
      address: arg.address,
      publicKey: new Uint8Array(arg.publicKey),
      chains: ["solana:localnet", "solana:devnet"],
      features: ["solana:signAndSendTransaction", "solana:signTransaction", "solana:signMessage"],
    };
    return account;
  };
  const listeners = new Set<Listener>();
  let connected = false;
  const toBase64 = (bytes: Uint8Array) => {
    let text = "";
    for (const b of bytes) text += String.fromCharCode(b);
    return btoa(text);
  };
  const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  // Read at call time: the binding is installed by Playwright, whatever the order of the init scripts.
  const call = (op: string, bytes: Uint8Array) =>
    (window as unknown as { __qaWallet(op: string, b64: string): Promise<string> })
      .__qaWallet(op, toBase64(bytes))
      .then(fromBase64);
  const wallet = {
    version: "1.0.0",
    name: "QA Test Wallet",
    icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxIDEiLz4=",
    chains: ["solana:localnet", "solana:devnet"],
    get accounts() {
      return connected ? [current()] : [];
    },
    features: {
      "standard:connect": {
        version: "1.0.0",
        connect: async () => {
          connected = true;
          listeners.forEach((listener) => listener({ accounts: [current()] }));
          return { accounts: [current()] };
        },
      },
      "standard:disconnect": { version: "1.0.0", disconnect: async () => void (connected = false) },
      "standard:events": {
        version: "1.0.0",
        on: (_event: string, listener: Listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
      "solana:signAndSendTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0],
        signAndSendTransaction: async (...inputs: { transaction: Uint8Array }[]) =>
          Promise.all(inputs.map(async (i) => ({ signature: await call("signAndSend", i.transaction) }))),
      },
      "solana:signTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0],
        signTransaction: async (...inputs: { transaction: Uint8Array }[]) =>
          Promise.all(inputs.map(async (i) => ({ signedTransaction: await call("sign", i.transaction) }))),
      },
      "solana:signMessage": {
        version: "1.0.0",
        signMessage: async (...inputs: { message: Uint8Array }[]) =>
          Promise.all(
            inputs.map(async (i) => ({ signedMessage: i.message, signature: await call("signMessage", i.message) })),
          ),
      },
    },
  };
  const register = ({ register }: { register(wallet: unknown): void }) => register(wallet);
  window.addEventListener("wallet-standard:app-ready", (event) => register((event as CustomEvent).detail));
  window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register }));
}
