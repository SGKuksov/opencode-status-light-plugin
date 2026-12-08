import type { DeviceState } from "./state.js"

export const DEFAULT_HEARTBEAT_INTERVAL_MS = 10_000
const RETRY_DELAYS_MS = [200, 500] as const

export interface StateDeliveryOptions {
  sendState: (state: DeviceState, signal?: AbortSignal) => Promise<void>
  sendHeartbeat: (signal?: AbortSignal) => Promise<void>
  signal?: AbortSignal
  onError?: (error: unknown) => void
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  heartbeatIntervalMs?: number
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason ?? new Error("Operation aborted"))
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort)
      resolve()
    }, ms)
    const abort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new Error("Operation aborted"))
    }
    signal?.addEventListener("abort", abort, { once: true })
  })
}

export function createStateDelivery(options: StateDeliveryOptions) {
  let desiredState: DeviceState = "IDLE"
  let deliveredState: DeviceState | undefined
  let forceDelivery = false
  let stopped = false
  let worker: Promise<void> | undefined
  let heartbeatWorker: Promise<void> | undefined
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined
  const sleep = options.sleep ?? delay

  const retry = async (action: () => Promise<void>): Promise<void> => {
    for (let attempt = 0; ; attempt += 1) {
      if (stopped || options.signal?.aborted) return
      try {
        await action()
        return
      } catch (error) {
        if (stopped || options.signal?.aborted) return
        const waitMs = RETRY_DELAYS_MS[attempt]
        if (waitMs === undefined) throw error
        await sleep(waitMs, options.signal)
      }
    }
  }

  const drain = (): Promise<void> => {
    if (stopped) return Promise.resolve()
    if (worker) return worker
    worker = (async () => {
      while (!stopped && (forceDelivery || desiredState !== deliveredState)) {
        const state = desiredState
        forceDelivery = false
        try {
          await retry(() => options.sendState(state, options.signal))
          if (!stopped && !options.signal?.aborted) deliveredState = state
        } catch (error) {
          options.onError?.(error)
          break
        }
      }
    })().finally(() => {
      worker = undefined
    })
    return worker
  }

  const sendHeartbeat = (): Promise<void> => {
    if (stopped || options.signal?.aborted) return Promise.resolve()
    if (heartbeatWorker) return heartbeatWorker
    heartbeatWorker = retry(() => options.sendHeartbeat(options.signal))
      .catch((error) => options.onError?.(error))
      .finally(() => {
        heartbeatWorker = undefined
      })
    return heartbeatWorker
  }

  const delivery = {
    publish(state: DeviceState): Promise<void> {
      if (stopped) return Promise.resolve()
      desiredState = state
      return drain()
    },
    async reconcile(): Promise<void> {
      if (stopped || options.signal?.aborted) return
      forceDelivery = true
      await drain()
      await sendHeartbeat()
    },
    start(): void {
      if (stopped || heartbeatTimer) return
      const interval = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS
      if (!Number.isInteger(interval) || interval < 1000) {
        throw new Error("Heartbeat interval must be at least 1000 ms")
      }
      void delivery.reconcile()
      heartbeatTimer = setInterval(() => {
        void delivery.reconcile()
      }, interval)
      options.signal?.addEventListener("abort", delivery.stop, { once: true })
    },
    stop(): void {
      if (stopped) return
      stopped = true
      if (heartbeatTimer) clearInterval(heartbeatTimer)
      heartbeatTimer = undefined
      options.signal?.removeEventListener("abort", delivery.stop)
    },
  }

  return delivery
}
