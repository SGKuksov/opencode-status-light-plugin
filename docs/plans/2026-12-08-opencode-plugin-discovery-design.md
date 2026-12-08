# OpenCode plugin and device discovery design

## Goal

Replace the legacy USB Serial integration with the Wi-Fi Status Light integration
described by Task 10, and set the npm package version to `1.0.0`.

## OpenCode integration

Implement the server plugin in TypeScript using the documented `@opencode/plugin`
API. Keep OpenCode event adaptation separate from session aggregation and device
transport. Subscribe only to documented events:

- `session.execution.started` -> WORKING
- `permission.asked` -> WAITING; `permission.replied` -> WORKING for a tracked
  session
- `session.execution.failed` -> ERROR for a bounded grace interval
- `session.execution.succeeded` -> DONE for a bounded grace interval
- `session.execution.interrupted` and `session.idle` -> clear that session;
  idle is not success

Across sessions use ERROR > WAITING > WORKING > DONE > IDLE. Expired errors and
completion indicators must not mask active sessions.

## Device integration and provisional contract

Discover devices through mDNS, with an explicitly configured IP/URL as fallback.
Do not scan arbitrary LAN ranges. Before sending state, query device identity and
require it to match the configured/paired Device ID.

The firmware/API is not present in the repository, so the following is a
provisional interface contract to unblock mock-tested plugin work, not a claim
of firmware compatibility:

- `GET /api/device` returns a stable Device ID and firmware version.
- `POST /api/pairing/start` opens a short pairing request; completion requires
  physical confirmation on the device.
- `POST /api/pairing/complete` exchanges the approved one-time pairing value for
  an opaque bearer credential.
- `POST /api/state` accepts one of WORKING, WAITING, ERROR, DONE, IDLE.
- `POST /api/heartbeat` reports OpenCode connectivity.

Assume HTTPS with the device certificate fingerprint verified during setup,
and never invent cryptographic primitives in the plugin. Credentials are opaque
and stored through the operating-system keychain, not OpenCode's general JSON
storage. The exact TLS provisioning, pairing paths, request/response schemas,
and firmware event compatibility must be reconciled with firmware before
claiming real-device support. If the credential library or host platform cannot
provide secure storage, pairing must fail closed.

Delivery is asynchronous and bounded: 1 s request timeout, limited retry with
backoff, deduplicated state queue, periodic current-state reconciliation, and a
10 s heartbeat. Cleanup aborts requests and timers. Failures are logged without
credentials.

## Validation

Use mock HTTP/mDNS/keychain adapters for unit and contract tests. Type-check
against the pinned OpenCode SDK. Verify packaging and README setup instructions.
No physical validation is claimed.
