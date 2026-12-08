import { createCredentialStore, type CredentialStore } from "./credential-store.js"
import {
  createDeviceClient,
  requestPinned,
  type DeviceClientOptions,
  type DeviceIdentityResponse,
  type DeviceRequester,
} from "./device-client.js"
import { discoverDevice, type DiscoveredDevice } from "./discovery.js"
import { OPEN_CODE_EVENT_TYPES, readSessionEvent } from "./open-code-events.js"
import { createStateDelivery } from "./state-delivery.js"
import { createStateTracker, getDeviceState, updateSession, type DeviceState } from "./state.js"

const DEFAULT_RECONNECT_INTERVAL_MS = 30_000
const DEFAULT_DONE_GRACE_MS = 1800
const DEFAULT_ERROR_GRACE_MS = 1800

interface StatusLightContext {
  options: Record<string, unknown>
  event: {
    subscribe(input: {
      types: readonly (typeof OPEN_CODE_EVENT_TYPES)[number][]
      signal: AbortSignal
    }): AsyncIterable<unknown>
  }
  app?: { version?: string }
}

interface ParsedOptions {
  deviceID: string
  deviceURL?: string
  certificateFingerprint?: string
  reconnectIntervalMs: number
  doneGraceMs: number
  errorGraceMs: number
}

export interface StatusLightRuntimeDependencies {
  credentials?: CredentialStore
  request?: DeviceRequester
  discover?: typeof discoverDevice
  createClient?: (options: DeviceClientOptions) => ReturnType<typeof createDeviceClient>
  log?: (message: string) => void
  now?: () => number
  wait?: (ms: number, signal: AbortSignal) => Promise<void>
}

function parseOptions(options: Record<string, unknown>): ParsedOptions {
  const deviceID = typeof options.deviceID === "string" ? options.deviceID.trim() : ""
  const deviceURL = typeof options.deviceURL === "string" ? options.deviceURL.trim() : ""
  const certificateFingerprint = typeof options.certificateFingerprint === "string"
    ? options.certificateFingerprint.trim()
    : ""
  const integer = (value: unknown, fallback: number, minimum: number): number => {
    return typeof value === "number" && Number.isInteger(value) && value >= minimum ? value : fallback
  }

  return {
    deviceID,
    ...(deviceURL ? { deviceURL } : {}),
    ...(certificateFingerprint ? { certificateFingerprint } : {}),
    reconnectIntervalMs: integer(options.reconnectIntervalMs, DEFAULT_RECONNECT_INTERVAL_MS, 1000),
    doneGraceMs: integer(options.doneGraceMs, DEFAULT_DONE_GRACE_MS, 450),
    errorGraceMs: integer(options.errorGraceMs, DEFAULT_ERROR_GRACE_MS, 450),
  }
}

function waitFor(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout>
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener("abort", finish)
      resolve()
    }
    timer = setTimeout(finish, ms)
    signal.addEventListener("abort", finish, { once: true })
  })
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "UnknownError"
}

export function handleOpenCodeEvent(
  event: unknown,
  tracker: ReturnType<typeof createStateTracker>,
  publish: (state: DeviceState) => void | Promise<void>,
  now = Date.now(),
  doneGraceMs = DEFAULT_DONE_GRACE_MS,
  errorGraceMs = DEFAULT_ERROR_GRACE_MS,
  onPublishError: (error: unknown) => void = () => {},
): boolean {
  const sessionEvent = readSessionEvent(event)
  if (!sessionEvent) return false
  updateSession(
    tracker,
    sessionEvent.sessionID,
    sessionEvent.type,
    now,
    doneGraceMs,
    errorGraceMs,
  )
  try {
    void Promise.resolve(publish(getDeviceState(tracker, now))).catch(onPublishError)
  } catch (error) {
    onPublishError(error)
  }
  return true
}

export function setupStatusLight(
  ctx: StatusLightContext,
  dependencies: StatusLightRuntimeDependencies = {},
): () => void {
  const options = parseOptions(ctx.options)
  const log = dependencies.log ?? ((message) => console.error(`[opencode-status-light] ${message}`))
  if (!options.deviceID) {
    log("configure plugin option `deviceID` with the Device ID printed on the device label")
    return () => {}
  }

  const controller = new AbortController()
  const signal = controller.signal
  const tracker = createStateTracker()
  const credentials = dependencies.credentials ?? createCredentialStore()
  const request = dependencies.request ?? requestPinned
  const discover = dependencies.discover ?? discoverDevice
  const makeClient = dependencies.createClient ?? createDeviceClient
  const now = dependencies.now ?? Date.now
  const wait = dependencies.wait ?? waitFor
  let client: ReturnType<typeof createDeviceClient> | undefined
  let deliveryStarted = false
  let lastConnectionNotice = ""
  let lastDeliveryNotice = ""

  const reportOnce = (kind: "connection" | "delivery", message: string) => {
    if (kind === "connection") {
      if (lastConnectionNotice === message) return
      lastConnectionNotice = message
    } else {
      if (lastDeliveryNotice === message) return
      lastDeliveryNotice = message
    }
    log(message)
  }

  const delivery = createStateDelivery({
    signal,
    sendState: (state, requestSignal) => {
      if (!client) throw new Error("DeviceNotConnected")
      return client.setState(state, requestSignal)
    },
    sendHeartbeat: (requestSignal) => {
      if (!client) throw new Error("DeviceNotConnected")
      return client.heartbeat(requestSignal)
    },
    onError: (error) => reportOnce("delivery", `device delivery failed (${errorName(error)})`),
  })

  const verifyIdentity = async (
    url: string,
    advertisedFingerprint?: string,
  ): Promise<DiscoveredDevice> => {
    const fingerprint = advertisedFingerprint ?? options.certificateFingerprint
    if (!fingerprint) throw new Error("A device TLS certificate fingerprint is required")
    const response = await request({
      url,
      path: "/api/device",
      method: "GET",
      certificateFingerprint: fingerprint,
      timeoutMs: 1000,
      signal,
    })
    if (!isDeviceIdentity(response)) throw new Error("Device API returned an invalid identity")
    return {
      url,
      deviceID: response.deviceID,
      certificateFingerprint: fingerprint,
    }
  }

  const connectLoop = async () => {
    while (!signal.aborted) {
      try {
        const device = await discover({
          ...(options.deviceURL ? { configuredURL: options.deviceURL } : {}),
          expectedDeviceID: options.deviceID,
          verifyIdentity,
        })
        const credential = await credentials.get(device.deviceID)
        if (!credential) throw new Error("DeviceNotPaired")
        const nextClient = makeClient({
          url: device.url,
          deviceID: device.deviceID,
          credential,
          certificateFingerprint: device.certificateFingerprint,
          request,
        })
        await nextClient.verifyIdentity(signal)
        if (signal.aborted) return

        client = nextClient
        lastConnectionNotice = ""
        const currentState = getDeviceState(tracker, now())
        if (!deliveryStarted) {
          deliveryStarted = true
          await delivery.publish(currentState)
          delivery.start()
        } else {
          void delivery.publish(currentState)
          void delivery.reconcile()
        }
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof Error && error.message === "DeviceNotPaired") {
          reportOnce("connection", "device is not paired; run `status-light-pair` to securely pair it")
        } else {
          reportOnce("connection", `device discovery or verification failed (${errorName(error)})`)
        }
      }
      await wait(options.reconnectIntervalMs, signal)
    }
  }

  const consumeEvents = async () => {
    while (!signal.aborted) {
      try {
        for await (const event of ctx.event.subscribe({
          types: [...OPEN_CODE_EVENT_TYPES],
          signal,
        })) {
          handleOpenCodeEvent(
            event,
            tracker,
            (state) => deliveryStarted ? delivery.publish(state) : undefined,
            now(),
            options.doneGraceMs,
            options.errorGraceMs,
            (error) => reportOnce("delivery", `unable to queue device state (${errorName(error)})`),
          )
        }
        if (!signal.aborted) reportOnce("connection", "OpenCode event stream ended; reconnecting")
      } catch (error) {
        if (signal.aborted) return
        reportOnce("connection", `OpenCode event stream failed (${errorName(error)}); reconnecting`)
      }
      if (!signal.aborted) await wait(1000, signal)
    }
  }

  void connectLoop()
  void consumeEvents()
  return () => {
    controller.abort()
    delivery.stop()
  }
}

function isDeviceIdentity(value: unknown): value is DeviceIdentityResponse {
  return typeof value === "object"
    && value !== null
    && "deviceID" in value
    && typeof value.deviceID === "string"
}
