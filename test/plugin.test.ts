import assert from "node:assert/strict"
import test from "node:test"
import { createStateTracker } from "../src/state.js"
import { handleOpenCodeEvent, setupStatusLight } from "../src/status-light.js"

test("OpenCode event handling updates and publishes without waiting for network delivery", () => {
  const tracker = createStateTracker()
  let release!: () => void
  const delayedSend = new Promise<void>((resolve) => { release = resolve })
  const published: string[] = []

  const handled = handleOpenCodeEvent(
    { type: "session.execution.started", data: { sessionID: "ses_1" } },
    tracker,
    (state) => {
      published.push(state)
      return delayedSend
    },
    100,
  )

  assert.equal(handled, true)
  assert.deepEqual(published, ["WORKING"])
  assert.equal(tracker.sessions.get("ses_1")?.state, "WORKING")
  release()
})

test("ignores unknown and malformed OpenCode events", () => {
  const tracker = createStateTracker()
  let publishes = 0
  const publish = () => { publishes += 1 }

  assert.equal(handleOpenCodeEvent({ type: "session.text.delta", data: {} }, tracker, publish, 100), false)
  assert.equal(handleOpenCodeEvent(null, tracker, publish, 100), false)
  assert.equal(publishes, 0)
})

test("plugin startup discovers, verifies, and connects the paired device", async () => {
  const sent: string[] = []
  let resolveWorking!: () => void
  const workingSent = new Promise<void>((resolve) => { resolveWorking = resolve })
  let testSignal: AbortSignal | undefined
  const cleanup = setupStatusLight({
    options: {
      deviceID: "device-1",
      certificateFingerprint: "ab".repeat(32),
    },
    event: {
      subscribe: ({ signal }) => {
        testSignal = signal
        return (async function* () {
          yield { type: "session.execution.started", data: { sessionID: "ses_1" } }
          await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }))
        })()
      },
    },
  }, {
    credentials: {
      get: async (deviceID) => deviceID === "device-1" ? "opaque-token" : undefined,
      set: async () => {},
      delete: async () => {},
    },
    discover: async () => ({
      url: "https://device.local",
      deviceID: "device-1",
      certificateFingerprint: "ab".repeat(32),
    }),
    createClient: () => ({
      verifyIdentity: async () => ({ deviceID: "device-1" }),
      setState: async (state) => {
        sent.push(state)
        if (state === "WORKING") resolveWorking()
      },
      heartbeat: async () => {},
    }),
    wait: async (_ms, signal) => {
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }))
    },
    log: () => {},
  })

  await workingSent
  assert.ok(testSignal)
  assert.ok(sent.includes("WORKING"))
  cleanup()
})
