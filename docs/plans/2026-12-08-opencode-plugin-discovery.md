# OpenCode Plugin and Discovery Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the legacy serial plugin with a TypeScript OpenCode plugin that discovers and verifies Wi-Fi Status Light devices, pairs through a provisional firmware contract, and delivers aggregated state reliably.

**Architecture:** Keep OpenCode event adaptation, session state aggregation, device discovery, pairing/credential storage, and HTTP delivery in separate modules. Use only documented OpenCode V2 events and an explicit provisional device contract; test device interactions with injected mock adapters because firmware is not present.

**Tech Stack:** TypeScript, `@opencode/plugin` 2.4.6, Node.js 20+, `bonjour-service`, `@napi-rs/keyring`, `tsx`, TypeScript.

---

### Task 1: Establish TypeScript package and version 1.0.0

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `tsconfig.json`
- Create: `src/index.ts`
- Create: `test/`

**Steps:**
1. Update package version to `1.0.0`, remove serialport, pin the OpenCode SDK, and add scripts for tests and typecheck.
2. Add TypeScript configuration and a minimal `Plugin.define` entrypoint with the documented plugin ID.
3. Generate the lockfile with `npm install`.
4. Run `npm run typecheck` and `npm test`; both must pass before expanding behavior.

### Task 2: Implement and test event adaptation and state aggregation

**Files:**
- Create: `src/state.ts`
- Create: `src/open-code-events.ts`
- Create: `test/state.test.ts`
- Create: `test/open-code-events.test.ts`

**Steps:**
1. Add tests for multiple sessions, priority `ERROR > WAITING > WORKING > DONE > IDLE`, error expiry, and the rule that idle/interruption is not success.
2. Add tests for documented event-to-state transitions and supported session ID payload locations.
3. Implement pure aggregation and event adaptation functions.
4. Run the focused tests, then typecheck.

### Task 3: Implement discovery, identity verification, pairing, and credentials

**Files:**
- Create: `src/discovery.ts`
- Create: `src/pairing.ts`
- Create: `src/credential-store.ts`
- Create: `src/pair-cli.ts`
- Create: `test/discovery.test.ts`
- Create: `test/pairing.test.ts`
- Create: `test/credential-store.test.ts`

**Steps:**
1. Test default and unique mDNS service discovery, configured URL/IP fallback, timeout, and Device ID mismatch rejection.
2. Test provisional physical-confirmation pairing flow, HTTPS certificate pin verification, and opaque-token handling.
3. Test keyring set/get/delete and fail-closed behavior if secure storage is unavailable.
4. Implement the smallest adapters needed by these tests; inject discovery, fetch, and keyring dependencies for deterministic tests.
5. Run the focused tests and typecheck.

### Task 4: Implement bounded asynchronous state delivery

**Files:**
- Create: `src/device-client.ts`
- Modify: `src/index.ts`
- Create: `test/device-client.test.ts`
- Create: `test/plugin.test.ts`

**Steps:**
1. Test 1 s request timeouts, limited retry/backoff, deduplicated bounded state queue, current-state reconciliation, 10 s heartbeat, and cancellation on cleanup.
2. Test that OpenCode event handling remains non-blocking and errors never log device credentials.
3. Implement device HTTP transport and connect it to the aggregation/event adapter.
4. Run focused tests, complete test suite, and typecheck.

### Task 5: Document provisional API and verify package

**Files:**
- Modify: `README.md`
- Create: `config.example.json`
- Modify: `package.json` (package files and exports as needed)

**Steps:**
1. Document installation, configuration, supported OpenCode version/events, mDNS and manual URL behavior, keyring pairing, and provisional firmware endpoints.
2. Clearly state the endpoint/TLS assumptions and that no real firmware/hardware validation is claimed.
3. Run `npm test`, `npm run typecheck`, and `npm pack --dry-run`.
4. Inspect the final diff and ensure the package contains all runtime files and README assets.
