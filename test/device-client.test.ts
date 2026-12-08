import assert from "node:assert/strict"
import test from "node:test"
import { createDeviceClient } from "../src/device-client.js"

const fingerprint = "fa".repeat(32)

test("verifies device identity before accepting it as paired", async () => {
  const client = createDeviceClient({
    url: "https://device.local",
    deviceID: "device-1",
    credential: "opaque-token",
    certificateFingerprint: fingerprint,
    request: async () => ({ deviceID: "device-1", firmwareVersion: "2.0.0" }),
  })

  assert.deepEqual(await client.verifyIdentity(), {
    deviceID: "device-1",
    firmwareVersion: "2.0.0",
  })
})

test("refuses a response from another device", async () => {
  const client = createDeviceClient({
    url: "https://device.local",
    deviceID: "device-1",
    credential: "opaque-token",
    certificateFingerprint: fingerprint,
    request: async () => ({ deviceID: "device-2" }),
  })

  await assert.rejects(client.verifyIdentity(), /Device ID mismatch/)
})

test("sends state and heartbeat with the paired identity, token and TLS pin", async () => {
  const calls: Array<Record<string, unknown>> = []
  const client = createDeviceClient({
    url: "https://device.local",
    deviceID: "device-1",
    credential: "opaque-token",
    certificateFingerprint: fingerprint,
    request: async (input) => {
      calls.push(input)
      return { ok: true }
    },
  })

  await client.setState("WAITING")
  await client.heartbeat()

  assert.deepEqual(calls.map((call) => call.path), ["/api/state", "/api/heartbeat"])
  assert.ok(calls.every((call) => call.url === "https://device.local"))
  assert.ok(calls.every((call) => call.credential === "opaque-token"))
  assert.ok(calls.every((call) => call.certificateFingerprint === fingerprint))
  assert.deepEqual(calls[0]?.body, { deviceID: "device-1", state: "WAITING" })
  assert.deepEqual(calls[1]?.body, { deviceID: "device-1", source: "opencode" })
})

test("applies the one-second request timeout and propagates cancellation", async () => {
  let received: Record<string, unknown> | undefined
  const client = createDeviceClient({
    url: "https://device.local",
    deviceID: "device-1",
    credential: "opaque-token",
    certificateFingerprint: fingerprint,
    request: async (input) => {
      received = input
      return { ok: true }
    },
  })
  const controller = new AbortController()
  await client.setState("WORKING", controller.signal)

  assert.equal(received?.timeoutMs, 1000)
  assert.equal(received?.signal, controller.signal)
})
