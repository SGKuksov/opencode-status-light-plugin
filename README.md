# OpenCode Status Light

Wi-Fi status indicator plugin for OpenCode. It reports aggregate session state to a Status Light device over a pinned HTTPS connection.

## Status and compatibility

Version 1.0.0 targets the OpenCode V2 plugin API (`@opencode/plugin` 2.4.6) and Node.js 20 or newer. Device firmware and its API are not yet available. The routes and fields documented below are a **provisional contract**, not verified hardware compatibility. The plugin has only been tested with mocked API responses and a local HTTPS test server.

## Install

Install the package with your OpenCode plugin setup, then add it to the project's OpenCode configuration:

```json
{
  "plugin": ["opencode-status-light"],
  "statusLight": {
    "deviceID": "DEVICE-ID-FROM-LABEL",
    "deviceURL": "https://192.168.1.40",
    "certificateFingerprint": "SHA256-FINGERPRINT-FROM-DEVICE"
  }
}
```

`deviceURL` is optional when mDNS is available. Discovery uses the `_opencode-light._tcp` service and does not scan the LAN. The configured URL must be HTTPS and point to the API root. Always set the expected Device ID. The fingerprint is a SHA-256 certificate fingerprint (64 hexadecimal characters, optionally colon-separated); it is pinned and checked on every TLS connection.

Pair the device once using the displayed six-digit code and confirm pairing physically on the device:

```sh
npx status-light-pair --url https://192.168.1.40 \
  --device-id DEVICE-ID-FROM-LABEL \
  --fingerprint SHA256-FINGERPRINT-FROM-DEVICE
```

The credential is stored in the operating system keyring (macOS Keychain, Windows Credential Manager, or Linux Secret Service). Pairing deliberately fails if the keyring is unavailable; credentials are not written to plugin configuration or disk files. On Linux, Secret Service must be running.

## Provisional device API

The plugin expects the following HTTPS endpoints. All requests validate the TLS certificate fingerprint. Authenticated requests use `Authorization: Bearer <credential>`.

- `GET /api/device` → `{ "deviceID": "...", "firmwareVersion": "..." }`
- `POST /api/pairing/start` → `{ "pairingID": "...", "physicalConfirmationRequired": true }`
- `POST /api/pairing/complete` with `{ "deviceID": "...", "pairingID": "...", "pairingCode": "000000" }` → `{ "deviceID": "...", "credential": "..." }`
- `POST /api/state` with `{ "deviceID": "...", "state": "WORKING|WAITING|ERROR|DONE|IDLE" }`
- `POST /api/heartbeat` with `{ "deviceID": "...", "source": "opencode" }`

The firmware team must agree and implement this contract before release against physical hardware. No plaintext HTTP fallback is supported.

## State behavior

The plugin aggregates sessions visible in OpenCode's event stream using priority `ERROR > WAITING > WORKING > DONE > IDLE`. Unknown/malformed events are ignored. An idle session is not considered a successful completion. `DONE` and `ERROR` are shown briefly before returning to the aggregate state. State updates are coalesced, deduplicated, retried with bounded backoff, and periodically reconciled; heartbeats are sent every 10 seconds. Discovery and event-stream reconnection do not block OpenCode event handling.

## Development

```sh
npm install
npm test
npm run typecheck
npm run build
npm pack --dry-run
```

See `docs/plans/2026-12-08-opencode-plugin-discovery-design.md` for design decisions and remaining firmware/API integration requirements.
