/**
 * Purpose: the icon service's entry point (Sprint 43 §7.2): reads its settings, opens the cache, re-reads the hidden
 *          mints every minute, warms the campaigns' tokens every `ICONS_PREFETCH_MS` when a read API is named, logs one
 *          line of counts by outcome every ten minutes (names and numbers only: no mint, URL, address or client key),
 *          and serves on loopback. A failed prefetch pass logs its error's name and waits for the next. Since the
 *          security review (M2): each re-read of the hidden list deletes every hidden mint's file at once, and every
 *          ten minutes the cache is swept and kept under `ICONS_MAX_BYTES`. Since 0.3.0 (§7.4), when `ICONS_TOKENS`
 *          names a cluster, the token list is built at start and every `ICONS_TOKENS_MS`, one pass at a time, its
 *          openable tokens' icons warmed after each; a failed pass logs its error's name and keeps the last list.
 *          Since RPC round 3 (2026-11-23) its client is the SDK's `rpcFor`, and one `rpc-minute` line a minute counts
 *          its RPC calls by method.
 * Version: 0.3.1 (round 3: the call count; 0.3.0, the token list; 0.2.0, the security review: the hidden purged, the
 *          sweep and the quota; 0.1.0, the entry point)
 * Sprint:  43 (the token beside its ticker); RPC round 3
 */
import { createRpcCalls, rpcFor } from "@brot/sdk/read";

import { loadIconsConfig } from "./config";
import { fetchIcon } from "./fetch-icon";
import { createHidden } from "./hidden";
import { createIcons } from "./icons";
import { createLimiter } from "./limits";
import { createUriReader } from "./metadata";
import { prefetchOnce } from "./prefetch";
import { createHandler } from "./server";
import { createStore } from "./store";
import { createTokenLists, type TokenLists } from "./tokens/list";

const config = loadIconsConfig();
// Round 3: the calls by method, one `rpc-minute` JSON line a minute when there were any.
const calls = createRpcCalls();
const rpc = rpcFor(config.rpcUrl, calls);
setInterval(() => {
  const counts = calls.take();
  if (counts) console.log(JSON.stringify({ ts: new Date().toISOString(), event: "rpc-minute", counts }));
}, 60_000).unref();
const hidden = createHidden(config.hiddenFile);
const store = createStore(config.dir);
const icons = createIcons({
  store,
  hidden,
  limiter: createLimiter(),
  readUri: createUriReader(rpc),
  fetchIcon: (uri) => fetchIcon(uri, { gateways: config.gateways }),
  now: () => Math.floor(Date.now() / 1_000),
});

icons.purgeHidden();
setInterval(() => {
  hidden.refresh();
  if (hidden.lastError()) console.error(`icons: the hidden list did not parse (${hidden.lastError()}); kept the last`);
  icons.purgeHidden();
}, 60_000);
setInterval(() => {
  const gone = store.sweep(Math.floor(Date.now() / 1_000), config.maxBytes);
  console.log(`icons: counts ${JSON.stringify(icons.counts())}; swept ${gone}; ${store.bytes()} bytes kept`);
}, 600_000);

if (config.campaignsUrl) {
  const campaignsUrl = config.campaignsUrl;
  let busy = false; // a pass longer than the interval is not started twice
  const pass = () => {
    if (busy) return;
    busy = true;
    prefetchOnce(campaignsUrl, rpc, icons)
      .then(
        (ran) => ran > 0 && console.log(`icons: prefetch fetched ${ran}`),
        (error) => console.error(`icons: prefetch failed (${error instanceof Error ? error.name : "Error"})`),
      )
      .finally(() => (busy = false));
  };
  pass();
  setInterval(pass, config.prefetchMs);
}

let tokens: TokenLists | null = null;
if (config.tokens) {
  const lists = createTokenLists({ rpc, mainnet: config.tokens === "mainnet", warm: (mint) => icons.warm(mint) });
  tokens = lists;
  let busy = false;
  const pass = () => {
    if (busy) return;
    busy = true;
    const started = Date.now();
    lists
      .refresh()
      .then(
        (list) =>
          console.log(
            `icons: token list of ${list.tokens.length} (${list.tokens.filter((t) => t.openable).length} openable) in ${Date.now() - started} ms`,
          ),
        (error) => console.error(`icons: the token list failed (${error instanceof Error ? error.name : "Error"})`),
      )
      .finally(() => (busy = false));
  };
  pass();
  setInterval(pass, config.tokensMs);
}

const handle = createHandler(icons, tokens);
Bun.serve({ hostname: config.host, port: config.port, fetch: handle });
console.log(`icons: listening on ${config.host}:${config.port}`);
