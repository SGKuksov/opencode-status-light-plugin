import { createHash } from "node:crypto"
import type { ClientRequestArgs } from "node:http"
import { Duplex } from "node:stream"
import https from "node:https"
import tls from "node:tls"
import type { DeviceState } from "./state.js"

export interface DeviceRequestInput {
  url: string
  path: string
  method: "GET" | "POST"
  certificateFingerprint: string
  credential?: string
  body?: Record<string, unknown>
  timeoutMs?: number
  signal?: AbortSignal
}

export type DeviceRequester = (input: DeviceRequestInput) => Promise<unknown>

export interface DeviceClientOptions {
  url: string
  deviceID: string
  credential: string
  certificateFingerprint: string
  request?: DeviceRequester
}

export interface DeviceIdentityResponse {
  deviceID: string
  firmwareVersion?: string
}

function normalizeFingerprint(value: string): string {
  return value.replaceAll(":", "").toLowerCase()
}

export function certificateMatchesFingerprint(rawCertificate: Buffer, fingerprint: string): boolean {
  const expected = normalizeFingerprint(fingerprint)
  if (!/^[a-f0-9]{64}$/.test(expected)) return false
  const actual = createHash("sha256").update(rawCertificate).digest("hex")
  return actual === expected
}

function createPinnedAgent(fingerprint: string): https.Agent {
  const agent = new https.Agent({ keepAlive: false, maxSockets: 1 })
  const pinnedAgent = agent as unknown as {
    createConnection(
      options: ClientRequestArgs,
      callback?: (error: Error | null, socket: Duplex) => void,
    ): Duplex | null | undefined
  }
  pinnedAgent.createConnection = ((options, callback) => {
    const hostname = String(options.hostname ?? options.host ?? "")
    const port = Number(options.port ?? 443)
    if (!callback) return undefined
    const socket = tls.connect({
      host: hostname,
      port,
      servername: netIsIP(hostname) ? undefined : hostname,
      rejectUnauthorized: false,
    })
    let callbackCalled = false

    const fail = (error: Error) => {
      if (callbackCalled) return
      callbackCalled = true
      socket.destroy()
      callback(error, socket)
    }

    socket.once("error", fail)
    socket.once("secureConnect", () => {
      const certificate = socket.getPeerCertificate()
      if (!certificate.raw || !certificateMatchesFingerprint(certificate.raw, fingerprint)) {
        fail(new Error("Device TLS certificate fingerprint mismatch"))
        return
      }
      if (callbackCalled) return
      callbackCalled = true
      callback(null, socket)
    })
    return undefined
  })
  return agent
}

function netIsIP(hostname: string): number {
  // Avoid an extra runtime dependency while handling IPv4 and IPv6 literal hosts.
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) return 4
  if (hostname.includes(":")) return 6
  return 0
}

export const requestPinned: DeviceRequester = (input) => {
  let baseURL: URL
  try {
    baseURL = new URL(input.url)
  } catch {
    return Promise.reject(new Error("Device URL must be a valid HTTPS URL"))
  }
  if (baseURL.protocol !== "https:" || baseURL.username || baseURL.password) {
    return Promise.reject(new Error("Device requests require an HTTPS URL"))
  }
  if (!input.path.startsWith("/api/") || input.path.includes("..")) {
    return Promise.reject(new Error("Device API path is invalid"))
  }
  const fingerprint = normalizeFingerprint(input.certificateFingerprint)
  if (!/^[a-f0-9]{64}$/.test(fingerprint)) {
    return Promise.reject(new Error("Device certificate fingerprint must be a SHA-256 fingerprint"))
  }

  return new Promise((resolve, reject) => {
    const agent = createPinnedAgent(fingerprint)
    const body = input.body === undefined ? undefined : JSON.stringify(input.body)
    const timeoutMs = input.timeoutMs ?? 1000
    let settled = false
    let timeout: ReturnType<typeof setTimeout> | undefined
    const cleanup = () => {
      if (timeout) clearTimeout(timeout)
      agent.destroy()
    }
    const finish = (error: Error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const succeed = (value: unknown) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(value)
    }
    const request = https.request(new URL(input.path, baseURL), {
      method: input.method,
      agent,
      signal: input.signal,
      headers: {
        accept: "application/json",
        ...(body ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) } : {}),
        ...(input.credential ? { authorization: `Bearer ${input.credential}` } : {}),
      },
    }, (response) => {
      const chunks: Buffer[] = []
      let size = 0
      response.on("data", (chunk: Buffer | string) => {
        const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += data.length
        if (size > 16 * 1024) {
          request.destroy(new Error("Device API response exceeded the size limit"))
          return
        }
        chunks.push(data)
      })
      response.on("error", (error) => finish(error))
      response.on("end", () => {
        const status = response.statusCode ?? 0
        if (status < 200 || status >= 300) {
          finish(new Error(`Device API request failed with HTTP ${status}`))
          return
        }
        const text = Buffer.concat(chunks).toString("utf8")
        if (!text) {
          succeed(undefined)
          return
        }
        try {
          succeed(JSON.parse(text) as unknown)
        } catch {
          finish(new Error("Device API returned invalid JSON"))
        }
      })
    })

    request.once("error", finish)
    timeout = setTimeout(() => {
      const error = new Error("Device API request timed out")
      request.destroy(error)
      finish(error)
    }, timeoutMs)
    request.setTimeout(timeoutMs, () => {
      const error = new Error("Device API request timed out")
      request.destroy(error)
      finish(error)
    })
    request.end(body)
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

export function createDeviceClient(options: DeviceClientOptions) {
  const url = new URL(options.url)
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Status Light devices must use HTTPS")
  }
  if (!options.deviceID.trim()) throw new Error("A Device ID is required")
  if (!options.credential.trim()) throw new Error("A paired device credential is required")
  if (!/^(?:[a-f\d]{2}:?){32}$/i.test(options.certificateFingerprint)) {
    throw new Error("A SHA-256 certificate fingerprint is required")
  }
  const request = options.request ?? requestPinned
  const common = {
    url: url.origin,
    certificateFingerprint: options.certificateFingerprint,
    credential: options.credential,
    timeoutMs: 1000,
  } satisfies Partial<DeviceRequestInput>

  return {
    async verifyIdentity(signal?: AbortSignal): Promise<DeviceIdentityResponse> {
      const response = await request({
        ...common,
        path: "/api/device",
        method: "GET",
        ...(signal ? { signal } : {}),
      })
      if (!isRecord(response) || typeof response.deviceID !== "string") {
        throw new Error("Device API returned an invalid identity")
      }
      if (response.deviceID !== options.deviceID) throw new Error("Device ID mismatch")
      return {
        deviceID: response.deviceID,
        ...(typeof response.firmwareVersion === "string" ? { firmwareVersion: response.firmwareVersion } : {}),
      }
    },
    async setState(state: DeviceState, signal?: AbortSignal): Promise<void> {
      await request({
        ...common,
        path: "/api/state",
        method: "POST",
        body: { deviceID: options.deviceID, state },
        ...(signal ? { signal } : {}),
      })
    },
    async heartbeat(signal?: AbortSignal): Promise<void> {
      await request({
        ...common,
        path: "/api/heartbeat",
        method: "POST",
        body: { deviceID: options.deviceID, source: "opencode" },
        ...(signal ? { signal } : {}),
      })
    },
  }
}
