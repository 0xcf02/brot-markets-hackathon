/**
 * Purpose: the wallet adapter the site runs (wallet-adapter-react's StandardWalletAdapter, resolved through its own
 *          dependencies) asks a devnet-only wallet, as the Mobile Wallet Adapter is, for devnet when the RPC URL names no
 *          cluster, as v5's relay does. With a plain Connection it refused before the wallet opened (the Android app,
 *          2026-11-06). Requests still go to the RPC URL.
 * Version: 0.1.0
 * Sprint:  the Android app on v5 (2026-11-06)
 */
import { describe, expect, test } from "bun:test";
import { dirname } from "node:path";
import { Connection, Keypair, PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";

import { ClusterConnection, clusterEndpoint } from "./cluster-connection";

const RELAY = "https://v5.brot.markets/rpc";

async function standardWalletAdapter() {
  const react = dirname(Bun.resolveSync("@solana/wallet-adapter-react", import.meta.dir));
  const bridge = dirname(Bun.resolveSync("@solana/wallet-standard-wallet-adapter-react", react));
  const base = Bun.resolveSync("@solana/wallet-standard-wallet-adapter-base", bridge);
  return (await import(base)).StandardWalletAdapter;
}

/** A Wallet Standard wallet whose one account holds devnet only, recording the chain of every send it is asked. */
function devnetOnlyWallet(key: Keypair, asked: string[]) {
  const account = {
    address: key.publicKey.toBase58(),
    publicKey: key.publicKey.toBytes(),
    chains: ["solana:devnet"],
    features: ["solana:signAndSendTransaction", "solana:signTransaction"],
  };
  return {
    version: "1.0.0",
    name: "Devnet only",
    icon: "data:image/svg+xml;base64,",
    chains: ["solana:devnet"],
    accounts: [account],
    features: {
      "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
      "standard:events": { version: "1.0.0", on: () => () => {} },
      "solana:signAndSendTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0],
        signAndSendTransaction: async (...inputs: { chain: string }[]) => {
          asked.push(...inputs.map((input) => input.chain));
          return inputs.map(() => ({ signature: new Uint8Array(64) }));
        },
      },
      "solana:signTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0],
        signTransaction: async () => {
          throw new Error("not used");
        },
      },
    },
  };
}

/** The adapter counts a wallet as installed only where `window` and `document` exist; it reads nothing else of them. */
function asInBrowser<T>(make: () => T): T {
  const scope = globalThis as Record<string, unknown>;
  const had = { window: "window" in scope, document: "document" in scope };
  if (!had.window) scope.window = scope;
  if (!had.document) scope.document = {};
  try {
    return make();
  } finally {
    if (!had.window) delete scope.window;
    if (!had.document) delete scope.document;
  }
}

async function sendThrough(connection: Connection) {
  const StandardWalletAdapter = await standardWalletAdapter();
  const key = Keypair.generate();
  const asked: string[] = [];
  const adapter = asInBrowser(() => new StandardWalletAdapter({ wallet: devnetOnlyWallet(key, asked) }));
  await adapter.connect();
  const message = new TransactionMessage({
    payerKey: key.publicKey,
    recentBlockhash: PublicKey.default.toBase58(),
    instructions: [],
  }).compileToV0Message();
  const sent = adapter.sendTransaction(new VersionedTransaction(message), connection);
  return { sent, asked };
}

describe("a send from the site to a devnet-only wallet", () => {
  test("a plain Connection on the relay asks for mainnet, and the adapter refuses before the wallet", async () => {
    const { sent, asked } = await sendThrough(new Connection(RELAY, "confirmed"));
    const refused = await sent.then(
      () => null,
      (error: Error) => error,
    );
    expect(refused?.name).toBe("WalletSendTransactionError");
    expect(asked).toEqual([]);
  });

  test("the cluster's connection on the relay asks the wallet for devnet", async () => {
    const { sent, asked } = await sendThrough(new ClusterConnection(RELAY, "devnet", { commitment: "confirmed" }));
    expect(typeof (await sent)).toBe("string");
    expect(asked).toEqual(["solana:devnet"]);
  });
});

describe("the cluster's connection", () => {
  test("still sends every request to the site's RPC", async () => {
    const urls: string[] = [];
    const fetch = (async (url: string, init: { body: string }) => {
      urls.push(String(url));
      const { id } = JSON.parse(init.body);
      return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: 7 }));
    }) as never;
    const connection = new ClusterConnection(RELAY, "devnet", { fetch });
    expect(await connection.getSlot()).toBe(7);
    expect(urls).toEqual([RELAY]);
  });

  test("names each known cluster by its public endpoint, and an unknown one by the RPC URL", () => {
    expect(new ClusterConnection(RELAY, "devnet").rpcEndpoint).toBe("https://api.devnet.solana.com");
    expect(new ClusterConnection(RELAY, "local").rpcEndpoint).toBe("http://localhost:8899");
    expect(new ClusterConnection(RELAY, "mainnet-beta").rpcEndpoint).toBe(clusterEndpoint("mainnet-beta")!);
    expect(new ClusterConnection(RELAY, "elsewhere").rpcEndpoint).toBe(RELAY);
  });
});
