import Bonjour from "bonjour-service"

export interface DeviceCandidate {
  url: string
  deviceID?: string
  certificateFingerprint?: string
}

export interface DeviceIdentity {
  deviceID: string
  certificateFingerprint: string
}

export interface DiscoveredDevice extends DeviceIdentity {
  url: string
}

export interface DiscoveryOptions {
  configuredURL?: string
  expectedDeviceID?: string
  timeoutMs?: number
  browse?: (timeoutMs: number) => Promise<DeviceCandidate[]>
  verifyIdentity?: (url: string, advertisedFingerprint?: string) => Promise<DeviceIdentity>
}

const DEFAULT_DISCOVERY_TIMEOUT_MS = 2000
const SERVICE_TYPE = "opencode-light"

function normalizeHttpsURL(value: string): string {
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new Error("Device URL must be a valid HTTPS URL")
  }

  if (parsed.protocol !== "https:") throw new Error("Status Light devices must use HTTPS")
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Device URL cannot contain credentials, query parameters, or fragments")
  }
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    throw new Error("Device URL must point to the API root")
  }

  return parsed.origin
}

function normalizeFingerprint(value: string): string {
  const fingerprint = value.replaceAll(":", "").toLowerCase()
  if (!/^[a-f0-9]{64}$/.test(fingerprint)) {
    throw new Error("Device certificate fingerprint must be a SHA-256 fingerprint")
  }
  return fingerprint
}

export async function discoverDevice(options: DiscoveryOptions): Promise<DiscoveredDevice> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_DISCOVERY_TIMEOUT_MS
  const candidates = options.configuredURL
    ? [{ url: normalizeHttpsURL(options.configuredURL) }]
    : await (options.browse ?? browseMdns)(timeoutMs)

  if (options.configuredURL && !options.expectedDeviceID) {
    throw new Error("An expected Device ID is required when using a configured URL")
  }
  if (!options.verifyIdentity) throw new Error("A device identity verifier is required")

  const toCheck = candidates.length > 0
    ? candidates
    : [{ url: "https://opencode-light.local" }]
  const mismatchedIDs = new Set<string>()
  let lastVerificationError: unknown

  for (const candidate of toCheck) {
    if (candidate.deviceID && options.expectedDeviceID && candidate.deviceID !== options.expectedDeviceID) {
      mismatchedIDs.add(candidate.deviceID)
      continue
    }

    const url = normalizeHttpsURL(candidate.url)
    let identity: DeviceIdentity
    try {
      identity = await options.verifyIdentity(url, candidate.certificateFingerprint)
    } catch (error) {
      if (options.configuredURL) throw error
      lastVerificationError = error
      continue
    }
    if (
      candidate.certificateFingerprint
      && normalizeFingerprint(candidate.certificateFingerprint)
        !== normalizeFingerprint(identity.certificateFingerprint)
    ) {
      lastVerificationError = new Error("Device certificate fingerprint mismatch")
      continue
    }
    if (candidate.deviceID && candidate.deviceID !== identity.deviceID) continue
    if (options.expectedDeviceID && identity.deviceID !== options.expectedDeviceID) {
      mismatchedIDs.add(identity.deviceID)
      continue
    }
    if (!options.expectedDeviceID) {
      throw new Error("Pairing requires an expected Device ID to be confirmed first")
    }

    return {
      url,
      deviceID: identity.deviceID,
      certificateFingerprint: normalizeFingerprint(identity.certificateFingerprint),
    }
  }

  if (mismatchedIDs.size > 0) {
    throw new Error(`Device ID mismatch: expected ${options.expectedDeviceID}`)
  }
  if (lastVerificationError instanceof Error) throw lastVerificationError
  throw new Error("No Status Light device found")
}

async function browseMdns(timeoutMs: number): Promise<DeviceCandidate[]> {
  return new Promise((resolve, reject) => {
    const candidates = new Map<string, DeviceCandidate>()
    let bonjour: Bonjour
    let browser: ReturnType<Bonjour["find"]> | undefined
    let pendingError: Error | undefined
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const cleanup = () => {
      if (timer) clearTimeout(timer)
      browser?.stop()
      bonjour?.destroy()
    }
    const finish = () => {
      if (settled) return
      settled = true
      cleanup()
      resolve([...candidates.values()])
    }
    const fail = (error: Error) => {
      if (settled) return
      if (!browser) {
        pendingError = error
        return
      }
      settled = true
      cleanup()
      reject(error)
    }

    const onUp = (service: {
      host: string
      port: number
      txt?: Record<string, unknown>
      addresses?: string[]
    }) => {
      const txt = service.txt ?? {}
      const host = service.host?.replace(/\.$/, "") || service.addresses?.[0]
      if (!host || !Number.isInteger(service.port) || service.port < 1 || service.port > 65535) return
      const url = `https://${host.includes(":") ? `[${host}]` : host}:${service.port}`
      const deviceID = typeof txt.deviceID === "string" ? txt.deviceID : undefined
      const certificateFingerprint = typeof txt.fingerprint === "string" ? txt.fingerprint : undefined
      candidates.set(url, {
        url,
        ...(deviceID ? { deviceID } : {}),
        ...(certificateFingerprint ? { certificateFingerprint } : {}),
      })
    }

    timer = setTimeout(finish, timeoutMs)
    bonjour = new Bonjour({}, fail)
    browser = bonjour.find({ type: SERVICE_TYPE, protocol: "tcp" })
    browser.on("up", onUp)
    if (pendingError) {
      fail(pendingError)
      return
    }
    browser.start()
  })
}
