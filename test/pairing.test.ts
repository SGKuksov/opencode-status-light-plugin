import assert from "node:assert/strict"
import test from "node:test"
import { pairDevice } from "../src/pairing.js"

const fingerprint = "ab".repeat(32)

test("pairs through the provisional physical-confirmation flow and saves the opaque token", async () => {
  const calls: Array<{ path: string; body: unknown; fingerprint: string }> = []
  const saved: Array<{ deviceID: string; credential: string }> = []
  const credentialStore = {
    get: async () => undefined,
    delete: async () => {},
    set: async (deviceID: string, credential: string) => { saved.push({ deviceID, credential }) },
  }

  await pairDevice({
    url: "https://status-light.local",
    deviceID: "device-1",
    certificateFingerprint: fingerprint,
    pairingCode: "042731",
    credentials: credentialStore,
    request: async (input) => {
      calls.push(input)
      if (input.path === "/api/pairing/start") {
        return { pairingID: "pair-1", physicalConfirmationRequired: true }
      }
      return { deviceID: "device-1", credential: "opaque-token" }
    },
  })

  assert.deepEqual(calls.map(({ path }) => path), ["/api/pairing/start", "/api/pairing/complete"])
  assert.ok(calls.every((call) => call.certificateFingerprint === fingerprint))
  assert.deepEqual(saved, [{ deviceID: "device-1", credential: "opaque-token" }])
})

test("refuses pairing responses for a different device", async () => {
  let saved = false
  const credentials = {
    get: async () => undefined,
    delete: async () => {},
    set: async () => { saved = true },
  }

  await assert.rejects(
    pairDevice({
      url: "https://status-light.local",
      deviceID: "device-1",
      certificateFingerprint: fingerprint,
      pairingCode: "042731",
      credentials,
      request: async ({ path }) => path.endsWith("/start")
        ? { pairingID: "pair-1", physicalConfirmationRequired: true }
        : { deviceID: "device-2", credential: "must-not-store" },
    }),
    /Device ID mismatch/,
  )
  assert.equal(saved, false)
})

test("rejects incomplete or unconfirmed pairing results", async () => {
  const credentials = { get: async () => undefined, delete: async () => {}, set: async () => {} }

  await assert.rejects(
    pairDevice({
      url: "https://status-light.local",
      deviceID: "device-1",
      certificateFingerprint: fingerprint,
      pairingCode: "042731",
      credentials,
      request: async ({ path }) => path.endsWith("/start")
        ? { pairingID: "pair-1", physicalConfirmationRequired: false }
        : { deviceID: "device-1", credential: "secret" },
    }),
    /physical confirmation/,
  )
})
