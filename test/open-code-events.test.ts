import assert from "node:assert/strict"
import test from "node:test"
import { readSessionEvent } from "../src/open-code-events.js"

test("reads documented session ID from the event data payload", () => {
  assert.deepEqual(
    readSessionEvent({ type: "session.execution.started", data: { sessionID: "ses_123" } }),
    { type: "session.execution.started", sessionID: "ses_123" },
  )
})

test("supports documented status and permission events", () => {
  assert.deepEqual(
    readSessionEvent({ type: "permission.asked", data: { sessionID: "ses_123" } }),
    { type: "permission.asked", sessionID: "ses_123" },
  )
  assert.deepEqual(
    readSessionEvent({ type: "session.execution.interrupted", data: { sessionID: "ses_123" } }),
    { type: "session.execution.interrupted", sessionID: "ses_123" },
  )
})

test("ignores unsupported events and malformed payloads", () => {
  assert.equal(readSessionEvent({ type: "session.step.started", data: { sessionID: "ses_123" } }), undefined)
  assert.equal(readSessionEvent({ type: "session.idle", data: {} }), undefined)
  assert.equal(readSessionEvent(null), undefined)
})
