/**
 * Purpose: the site's Next.js settings: the security headers and the Content-Security-Policy (Sprint 09, X2.5). The
 *          policy allows the page's own origin, the one RPC origin the browser reads from (NEXT_PUBLIC_RPC_URL), the
 *          read API (NEXT_PUBLIC_API_URL) and the Mobile Wallet Adapter's socket on the phone itself, with the one
 *          request to http://localhost by which Chrome asks for the local network permission first; nothing else. No
 *          third-party script and no framing by another origin. And A-8: the program deploy a build is for, baked into
 *          the bundle as NEXT_PUBLIC_PROGRAM_DEPLOY_SLOT. And the path the site is served under (NEXT_PUBLIC_BASE_PATH,
 *          `/dev0x` on brot.markets; none locally). Search engines may index it since 2026-10-19 (the founder's word).
 *          And the team's wallets of the admin panel (NEXT_PUBLIC_ADMIN_WALLETS): anything in the list that is not an
 *          address stops the build, without quoting it. With NEXT_PUBLIC_UMAMI_HOST and NEXT_PUBLIC_UMAMI_WEBSITE_ID
 *          (lib/umami.ts), our own Umami may load its script and send to its origin; without them nothing changes.
 *          And the Proxy's body limit, above a Brioche file's 25 MB (Brioche Q2). And Pretzel F3: an artifact's file has
 *          its own closed, sandboxed policy and may be framed by the site's own pages (features/admin/pretzel/
 *          artifact-policy.ts); every other page keeps `frame-ancestors 'none'`. Since Sprint 43 `img-src` names the
 *          read API's origin too, for the token pictures it serves (`/api/v1/icons/<mint>`): the same origin on
 *          v5.brot.markets, that one origin elsewhere, never a wildcard.
 * Version: 0.13.0 (Sprint 43: the API's origin for pictures; 0.12.0, MWA's local network permission request; 0.11.0,
 *          the artifact's file, Pretzel F3; 0.10.0, the Proxy's body limit, Brioche Q2; 0.9.0, our Umami's origin,
 *          captação Sprint 4; 0.8.0, the team's wallets; 0.7.0, indexable; 0.6.0, the MWA socket; 0.5.0, the base
 *          path; 0.4.0, A-8's slot)
 * Sprint:  09 (site shell, theme and wallet); the admin panel; 43
 */
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import { deploySlotFrom, readProgramDeploy, rpcFor } from "@brot/sdk/read";
import { umamiFrom } from "./lib/umami";

import { parseAllowlist } from "./features/admin/access/allowlist";
import { ARTIFACT_FILE_CSP, ARTIFACT_FILE_SOURCE } from "./features/admin/pretzel/artifact-policy";

// A-5: no client holds a paid key. NEXT_PUBLIC_* values ship in the bundle (and the re-check panel prints the RPC URL),
// so a URL carrying a key in its query or its credentials stops the build. A key hidden in a path cannot be told apart.
for (const name of ["NEXT_PUBLIC_RPC_URL", "NEXT_PUBLIC_CLOAK_RPC_URL"]) {
  const raw = process.env[name];
  if (!raw) continue;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    continue;
  }
  if (url.search || url.username || url.password) {
    throw new Error(`${name} must not carry a key (query string or credentials): it ships to every browser`);
  }
}

// The admin panel's list ships to every browser, so it holds public addresses only. An entry that is not one is a typo
// (or, worse, a pasted key): the build stops and names how many, never what they are.
(() => {
  const { invalid } = parseAllowlist(process.env.NEXT_PUBLIC_ADMIN_WALLETS);
  if (invalid.length > 0) {
    throw new Error(`NEXT_PUBLIC_ADMIN_WALLETS holds ${invalid.length} entry(ies) that are not Solana addresses`);
  }
})();

const rpcOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_RPC_URL ?? "https://api.devnet.solana.com").origin;
  } catch {
    return "https://api.devnet.solana.com";
  }
})();
const wsOrigin = rpcOrigin.replace(/^http/, "ws");
// The read API (Sprint 08) is the site's only other origin; its address is public configuration, never a secret.
const apiOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4220").origin;
  } catch {
    return "http://127.0.0.1:4220";
  }
})();

// The Mobile Wallet Adapter on Android: the wallet app on the same phone listens on a random loopback port, and the page
// connects to ws://localhost:<port>/solana-wallet (@solana-mobile/mobile-wallet-adapter-protocol). Without this source
// the policy refused every MWA connection (seen in the Android app on an emulator, 2026-10-15).
const mwaSocket = "ws://localhost:*";
// Before that socket, in Chrome on Android, @solana-mobile/wallet-standard-mobile 0.6 asks for Chrome's local network
// permission ("Apps on device"): its "Continue to Allow" button fetches http://localhost, and Chrome prompts on that
// request. Without this source the policy refused the fetch before Chrome asked, so nothing happened and the connection
// waited forever (a Seeker, 2026-11-09). Only the default port: that request names no other.
const mwaPermission = "http://localhost";

// The path the site is served under: `/dev0x` on brot.markets, where the tunnel sends it (deploy/vps/README.md, "The
// site under /dev0x"); none locally and in the web smoke. Inlined in the bundle at build time (lib/base-path.ts).
const basePath = (() => {
  const raw = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  if (raw !== "" && !/^(\/[a-z0-9-]+)+$/.test(raw)) {
    throw new Error("NEXT_PUBLIC_BASE_PATH must look like /dev0x: a leading slash and no trailing one");
  }
  return raw;
})();

// Our Umami (decision of 20/10/2026: measure the closed beta on /dev0x), only when both values are set at build time.
const umamiOrigin = umamiFrom(process.env)?.origin;

const csp = [
  "default-src 'self'",
  ["script-src 'self' 'unsafe-inline'", umamiOrigin].filter(Boolean).join(" "),
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${apiOrigin}`,
  "font-src 'self' data:",
  [`connect-src 'self' ${rpcOrigin} ${wsOrigin} ${apiOrigin} ${mwaSocket} ${mwaPermission}`, umamiOrigin]
    .filter(Boolean)
    .join(" "),
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// The anonymous mode (/private) alone runs Cloak (features/private-mode/cloak.ts): its prover is WebAssembly with
// workers, its circuits come from Google Cloud Storage, its relay is api.cloak.ag and its RPC is a mainnet one; its
// Zcash exit asks NEAR Intents' 1Click (features/private-mode/one-click.ts). Every other page keeps the policy above,
// so the pages that sign entries never allow any of it.
const cloakRpcOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_CLOAK_RPC_URL ?? "https://solana-rpc.publicnode.com").origin;
  } catch {
    return "https://solana-rpc.publicnode.com";
  }
})();
const cloakCsp = [
  csp
    .replace("script-src 'self' 'unsafe-inline'", "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'")
    .replace(
      /connect-src ([^;]*)/,
      `connect-src $1 https://api.cloak.ag https://storage.googleapis.com ${cloakRpcOrigin} https://1click.chaindefuser.com`,
    ),
  "worker-src 'self' blob:",
].join("; ");

const nextConfig: NextConfig = {
  ...(basePath ? { basePath } : {}),
  // The creation box was /abrir until 2026-10-19 (Ronaldo: "/abrir vire /open"); links already shared, prefilled ones
  // included (the query passes through), land on /open.
  async redirects() {
    return [{ source: "/abrir", destination: "/open", permanent: true }];
  },
  // The Proxy (proxy.ts) covers /admin, and Next buffers a body it sees up to this size and cuts the rest without an
  // error (docs: proxyClientMaxBodySize, 10 MB by default). A Brioche file may have 25 MB, so the limit sits above it.
  experimental: { proxyClientMaxBodySize: "26mb" },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // Later rules win for the same header: /private gets Cloak's policy.
      { source: "/private", headers: [{ key: "Content-Security-Policy", value: cloakCsp }] },
      // An artifact's file (Pretzel F3): closed and sandboxed, and framed by the panel's own pages only.
      {
        source: ARTIFACT_FILE_SOURCE,
        headers: [
          { key: "Content-Security-Policy", value: ARTIFACT_FILE_CSP },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
};

/**
 * A-8: the program deploy (ProgramData's slot) this build is for. Given in NEXT_PUBLIC_PROGRAM_DEPLOY_SLOT, or read once
 * through the site's RPC when the site is built or served in development (the build's workers load this file again and
 * find it in the environment). A failed read leaves it empty: that build does not sign until it is built again. Build
 * the site again after every program upgrade; until then the old bundle pauses signing.
 */
async function deploySlot(phase: string): Promise<string> {
  const given = process.env.NEXT_PUBLIC_PROGRAM_DEPLOY_SLOT;
  if (given !== undefined) return deploySlotFrom(given) === null ? "" : given;
  if (phase !== PHASE_PRODUCTION_BUILD && phase !== PHASE_DEVELOPMENT_SERVER) return "";
  let slot = "";
  try {
    slot = (
      await readProgramDeploy(rpcFor(process.env.NEXT_PUBLIC_RPC_URL ?? "https://api.devnet.solana.com"))
    ).slot.toString();
    console.log(`A-8: this build is for the program deploy at slot ${slot}`);
  } catch (error) {
    console.warn(
      `A-8: the program's deploy could not be read (${error instanceof Error ? error.name : "error"}); this build will not sign`,
    );
  }
  process.env.NEXT_PUBLIC_PROGRAM_DEPLOY_SLOT = slot;
  return slot;
}

export default async function config(phase: string): Promise<NextConfig> {
  return { ...nextConfig, env: { NEXT_PUBLIC_PROGRAM_DEPLOY_SLOT: await deploySlot(phase) } };
}
