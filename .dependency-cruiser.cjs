/**
 * Purpose: the import rules of the SDK and its consumers (proposal 2.3 and 3.2; TP 3.2, 10): the read
 *          half never imports the transaction half; the SDK imports no Node built-in, no React, Next.js
 *          or React Native, nothing from the app, the tests, the scripts or the services, and never the
 *          Codama client's error module (it reads `process.env`); the indexer, the relay and, since Sprint 31,
 *          the ledger service import only the read half. `bun run lint:sdk` runs it, with the SDK's own
 *          typecheck for DOM and Node globals.
 * Version: 0.1.3 (Sprint 57: the read list kept from tx and the app; 0.1.2, Sprint 31: the ledger service under the read-only rule)
 * Sprint:  05 (SDK); 31; 57
 *
 * The rules see direct imports. That is why `read` and `tx` may not import `schemas` at all: through it, zod
 * would reach them one step removed. tests/sdk/boundaries.test.ts plants one violation of each rule in a
 * copy of the SDK and fails unless every rule fires.
 */
module.exports = {
  forbidden: [
    {
      name: "sdk-read-never-imports-tx",
      comment: "The read path (indexer, relay) must not be able to build a transaction (proposal 2.3).",
      severity: "error",
      from: { path: "^packages/sdk/src/(read|schemas)/" },
      to: { path: "^packages/sdk/src/tx/" },
    },
    {
      name: "sdk-read-tx-without-zod",
      comment: "read and tx bundle with React Native's default Babel preset; zod 4 needs export-namespace-from.",
      severity: "error",
      from: { path: "^packages/sdk/src/(read|tx)/" },
      to: { path: "node_modules/zod/" },
    },
    {
      name: "sdk-read-tx-never-import-schemas",
      comment: "schemas is zod's own entry point (@brot/sdk/schemas): imported by read or tx, zod would follow.",
      severity: "error",
      from: { path: "^packages/sdk/src/(read|tx)/" },
      to: { path: "^packages/sdk/src/schemas/" },
    },
    {
      name: "sdk-no-node-builtins",
      comment: "The SDK runs in browsers and under React Native (proposal 3.2): no Node built-in.",
      severity: "error",
      from: { path: "^packages/sdk/src/" },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "sdk-no-frameworks",
      comment: "Framework-free (proposal 3.2): no React, React Native, Next.js, web3.js v1 or Anchor in the SDK.",
      severity: "error",
      from: { path: "^packages/sdk/src/" },
      to: { path: "(^|/)(react|react-dom|react-native|next|@solana/web3\\.js|@anchor-lang|@coral-xyz)(/|$)" },
    },
    {
      name: "sdk-self-contained",
      comment: "The SDK is the shared library; it imports nothing from the code that uses it.",
      severity: "error",
      from: { path: "^packages/sdk/src/" },
      to: { path: "^(app|tests|scripts|services)/" },
    },
    {
      name: "sdk-not-codama-errors",
      comment: "The generated errors module reads process.env (a Node global); messages come from the IDL.",
      severity: "error",
      from: { path: "^packages/sdk/src/(read|tx|schemas)/" },
      to: { path: "^packages/sdk/src/idl/generated/(errors/|index\\.ts$)" },
    },
    {
      name: "read-services-import-read-only",
      comment:
        "The indexer, the relay and the ledger import only @brot/sdk/read (TP 3.5; Sprint 31): they never build a transaction.",
      severity: "error",
      from: { path: "^services/(indexer|rpc|ledger)/" },
      to: { path: "^packages/sdk/src/tx/" },
    },
    {
      name: "tx-and-app-never-import-the-read-list",
      comment:
        "The services' read list (what a decoder reads, the union of both builds, Sprint 57 A4) must never reach a send or the site: " +
        "the transaction half and the app follow the build's own list (clusters.ts). Services import it as @brot/sdk/service-read.",
      severity: "error",
      from: { path: "^(packages/sdk/src/tx/|app/)" },
      to: { path: "^packages/sdk/src/read/clusters-read\\.ts$" },
    },
    {
      name: "sdk-no-circular",
      severity: "error",
      from: { path: "^packages/sdk/src/(read|tx|schemas)/" },
      to: { circular: true },
    },
  ],
  options: {
    // Packages are recorded as dependencies but not walked into; excluding them would hide them from the rules.
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      extensions: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".json"],
    },
  },
};
