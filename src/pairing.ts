import type { CredentialStore } from "./credential-store.js"

export interface PairingRequest {
  url: string
  path: "/api/pairing/start" | "/api/pairing/complete"
  method: "POST"
  body: Record<string, string>
  certificateFingerprint: string
}

export interface PairDeviceOptions {
  url: string
  deviceID: string
  certificateFingerprint: string
  pairingCode: string
  credentials: CredentialStore
  request: (input: PairingRequest) => Promise<unknown>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

export async function pairDevice(options: PairDeviceOptions): Promise<void> {
  const url = new URL(options.url)
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("Pairing requires a trusted HTTPS device URL")
  }
  if (!options.deviceID.trim()) throw new Error("An expected Device ID is required for pairing")
  if (!/^[a-f\d:]{64,95}$/i.test(options.certificateFingerprint)) {
    throw new Error("A valid SHA-256 certificate fingerprint is required")
  }
  if (!/^\d{6}$/.test(options.pairingCode)) {
    throw new Error("Pairing code must contain six digits")
  }

  const start = await options.request({
    url: url.origin,
    path: "/api/pairing/start",
    method: "POST",
    body: { deviceID: options.deviceID },
    certificateFingerprint: options.certificateFingerprint,
  })
  if (!isRecord(start) || typeof start.pairingID !== "string" || !start.pairingID) {
    throw new Error("Device did not return a valid pairing request")
  }
  if (start.physicalConfirmationRequired !== true) {
    throw new Error("Pairing requires physical confirmation on the device")
  }

  const complete = await options.request({
    url: url.origin,
    path: "/api/pairing/complete",
    method: "POST",
    body: { deviceID: options.deviceID, pairingID: start.pairingID, pairingCode: options.pairingCode },
    certificateFingerprint: options.certificateFingerprint,
  })
  if (!isRecord(complete) || complete.deviceID !== options.deviceID) {
    throw new Error("Device ID mismatch in pairing response")
  }
  if (typeof complete.credential !== "string" || !complete.credential.trim()) {
    throw new Error("Device did not return a valid pairing credential")
  }

  await options.credentials.set(options.deviceID, complete.credential)
}
