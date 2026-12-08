import assert from "node:assert/strict"
import test from "node:test"
import { parsePairingArgs } from "../src/pair-cli.js"

test("parses the pairing URL, Device ID, and certificate fingerprint", () => {
  assert.deepEqual(
    parsePairingArgs([
      "--url", "https://192.168.1.20",
      "--device-id", "device-1",
      "--fingerprint", "ab".repeat(32),
    ]),
    {
      url: "https://192.168.1.20",
      deviceID: "device-1",
      certificateFingerprint: "ab".repeat(32),
    },
  )
})

test("rejects missing, duplicate, and unknown arguments", () => {
  assert.throws(() => parsePairingArgs([]), /--url, --device-id, and --fingerprint/)
  assert.throws(() => parsePairingArgs([
    "--url", "https://device.local",
    "--device-id", "one",
    "--device-id", "two",
    "--fingerprint", "ab".repeat(32),
  ]), /Duplicate argument/)
  assert.throws(() => parsePairingArgs(["--password", "secret"]), /Unknown argument/)
})
