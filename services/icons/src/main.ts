/**
 * Purpose: the icon service's entry point (Sprint 43 §7.2): reads its settings, opens the cache, re-reads the hidden
 *          mints every minute, warms the campaigns' tokens every `ICONS_PREFETCH_MS` when a read API is named, logs one
 *          line of counts by outcome every ten minutes (names and numbers only: no mint, URL, address or client key),
 *          and serves on loopback. A failed prefetch pass logs its error's name and waits for the next. Since the
 *          security review (M2): each re-read of the hidden list deletes every hidden mint's file at once, and every
 *          ten minutes the cache is swept and kept under `ICONS_MAX_BYTES`.
 * Version: 0.2.0 (the security review: the hidden purged, the sweep and the quota; 0.1.0, the entry point)
 * Sprint:  43 (the token beside its ticker)
 */
import { createSolanaRpc } from "@solana/kit";

import { loadIconsConfig } from "./config";
import { fetchIcon } from "./fetch-icon";
import { createHidden } from "./hidden";
import { createIcons } from "./icons";
import { createLimiter } from "./limits";
import { createUriReader } from "./metadata";
import { prefetchOnce } from "./prefetch";
import { createHandler } from "./server";
import { createStore } from "./store";

const config = loadIconsConfig();
const rpc = createSolanaRpc(config.rpcUrl);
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

const handle = createHandler(icons);
Bun.serve({ hostname: config.host, port: config.port, fetch: handle });
console.log(`icons: listening on ${config.host}:${config.port}`);
