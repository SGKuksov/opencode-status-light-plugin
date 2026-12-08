import assert from "node:assert/strict"
import test from "node:test"
import { createStateDelivery, DEFAULT_HEARTBEAT_INTERVAL_MS } from "../src/state-delivery.js"

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve }
}

test("coalesces pending state changes to the latest state with one in-flight request", async () => {
  const gate = deferred()
  const started = deferred()
  const sent: string[] = []
  const delivery = createStateDelivery({
    sendState: async (state) => {
      sent.push(state)
      if (sent.length === 1) {
        started.resolve()
        await gate.promise
      }
    },
    sendHeartbeat: async () => {},
    sleep: async () => {},
  })

  void delivery.publish("WORKING")
  await started.promise
  void delivery.publish("WAITING")
  const finalWrite = delivery.publish("ERROR")
  gate.resolve()
  await finalWrite

  assert.deepEqual(sent, ["WORKING", "ERROR"])
  delivery.stop()
})

test("deduplicates state updates and retries transient failures with bounded backoff", async () => {
  const sent: string[] = []
  const delays: number[] = []
  let attempts = 0
  const delivery = createStateDelivery({
    sendState: async (state) => {
      attempts += 1
      if (attempts < 3) throw new Error("temporary failure")
      sent.push(state)
    },
    sendHeartbeat: async () => {},
    sleep: async (ms) => { delays.push(ms) },
  })

  await delivery.publish("IDLE")
  await delivery.publish("IDLE")

  assert.equal(attempts, 3)
  assert.deepEqual(delays, [200, 500])
  assert.deepEqual(sent, ["IDLE"])
  delivery.stop()
})

test("reconciliation resends current state and sends a heartbeat", async () => {
  const calls: string[] = []
  const delivery = createStateDelivery({
    sendState: async (state) => { calls.push(`state:${state}`) },
    sendHeartbeat: async () => { calls.push("heartbeat") },
    sleep: async () => {},
  })

  await delivery.publish("WORKING")
  await delivery.reconcile()

  assert.deepEqual(calls, ["state:WORKING", "state:WORKING", "heartbeat"])
  assert.equal(DEFAULT_HEARTBEAT_INTERVAL_MS, 10_000)
  delivery.stop()
})

test("stop prevents future state and heartbeat requests", async () => {
  let calls = 0
  const delivery = createStateDelivery({
    sendState: async () => { calls += 1 },
    sendHeartbeat: async () => { calls += 1 },
    sleep: async () => {},
  })
  delivery.stop()
  await delivery.publish("ERROR")
  await delivery.reconcile()
  assert.equal(calls, 0)
})
