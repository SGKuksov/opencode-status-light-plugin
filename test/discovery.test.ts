import assert from "node:assert/strict"
import test from "node:test"
import { discoverDevice } from "../src/discovery.js"

const identity = async (url: string) => ({
  deviceID: url.includes("second") ? "device-2" : "device-1",
  certificateFingerprint: "AA".repeat(32),
})

test("discovers a unique mDNS service and verifies its device identity", async () => {
  const result = await discoverDevice({
    expectedDeviceID: "device-2",
    browse: async () => [
      { url: "https://first.local:443", deviceID: "device-1" },
      { url: "https://second.local:443", deviceID: "device-2" },
    ],
    verifyIdentity: identity,
  })

  assert.deepEqual(result, {
    url: "https://second.local",
    deviceID: "device-2",
    certificateFingerprint: "aa".repeat(32),
  })
})

test("uses an explicitly configured HTTPS URL as the discovery fallback", async () => {
  const result = await discoverDevice({
    configuredURL: "https://192.168.1.22:443/",
    expectedDeviceID: "device-1",
    browse: async () => assert.fail("mDNS must not run when URL is configured"),
    verifyIdentity: async () => ({
      deviceID: "device-1",
      certificateFingerprint: "BB".repeat(32),
    }),
  })

  assert.equal(result.url, "https://192.168.1.22")
})

test("rejects a Device ID mismatch and never accepts plaintext HTTP", async () => {
  await assert.rejects(
    discoverDevice({
      expectedDeviceID: "expected",
      configuredURL: "https://device.local",
      browse: async () => [],
      verifyIdentity: async () => ({
        deviceID: "different",
        certificateFingerprint: "CC".repeat(32),
      }),
    }),
    /Device ID mismatch/,
  )

  await assert.rejects(
    discoverDevice({
      configuredURL: "http://device.local",
      expectedDeviceID: "device-1",
      browse: async () => [],
      verifyIdentity: identity,
    }),
    /HTTPS/,
  )
})

test("requires the caller to confirm a discovered Device ID before pairing", async () => {
  await assert.rejects(
    discoverDevice({
      browse: async () => [{ url: "https://device.local:443" }],
      verifyIdentity: async () => ({
        deviceID: "device-1",
        certificateFingerprint: "DD".repeat(32),
      }),
    }),
    /expected Device ID/,
  )
})

test("rejects a service whose advertised certificate fingerprint does not match TLS", async () => {
  await assert.rejects(
    discoverDevice({
      expectedDeviceID: "device-1",
      browse: async () => [{
        url: "https://device.local",
        certificateFingerprint: "DD".repeat(32),
      }],
      verifyIdentity: async () => ({
        deviceID: "device-1",
        certificateFingerprint: "EE".repeat(32),
      }),
    }),
    /certificate fingerprint mismatch/,
  )
})

test("continues discovery after one stale mDNS service and selects a valid matching device", async () => {
  const device = await discoverDevice({
    expectedDeviceID: "device-1",
    browse: async () => [
      { url: "https://stale.local", deviceID: "device-1", certificateFingerprint: "00".repeat(32) },
      { url: "https://online.local", deviceID: "device-1", certificateFingerprint: "11".repeat(32) },
    ],
    verifyIdentity: async (url) => {
      if (url.includes("stale")) throw new Error("connection refused")
      return { deviceID: "device-1", certificateFingerprint: "11".repeat(32) }
    },
  })

  assert.equal(device.url, "https://online.local")
})
