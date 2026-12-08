import assert from "node:assert/strict"
import test from "node:test"
import { createStateTracker, getDeviceState, updateSession } from "../src/state.js"

test("aggregates sessions by ERROR, WAITING, WORKING priority", () => {
  const tracker = createStateTracker()
  updateSession(tracker, "working", "session.execution.started", 1)
  updateSession(tracker, "waiting", "permission.asked", 2)
  updateSession(tracker, "failed", "session.execution.failed", 3)

  assert.equal(getDeviceState(tracker, 4), "ERROR")
  updateSession(tracker, "failed", "session.idle", 5)
  assert.equal(getDeviceState(tracker, 5), "WAITING")
  updateSession(tracker, "waiting", "permission.replied", 6)
  assert.equal(getDeviceState(tracker, 6), "WORKING")
})

test("an error expires and does not hide another active session", () => {
  const tracker = createStateTracker()
  updateSession(tracker, "failed", "session.execution.failed", 100, 100, 20)
  updateSession(tracker, "working", "session.execution.started", 110)

  assert.equal(getDeviceState(tracker, 119), "ERROR")
  assert.equal(getDeviceState(tracker, 120), "WORKING")
})

test("successful completion shows DONE only when no other session is active", () => {
  const tracker = createStateTracker()
  updateSession(tracker, "one", "session.execution.started", 10)
  updateSession(tracker, "two", "session.execution.started", 10)
  updateSession(tracker, "one", "session.execution.succeeded", 20, 50)

  assert.equal(getDeviceState(tracker, 30), "WORKING")
  updateSession(tracker, "two", "session.idle", 35)
  assert.equal(getDeviceState(tracker, 35), "DONE")
  assert.equal(getDeviceState(tracker, 70), "IDLE")
})

test("idle and interruption clear a session without indicating success", () => {
  const idle = createStateTracker()
  updateSession(idle, "one", "session.execution.started", 1)
  updateSession(idle, "one", "session.idle", 2)
  assert.equal(getDeviceState(idle, 2), "IDLE")

  const interrupted = createStateTracker()
  updateSession(interrupted, "one", "session.execution.started", 1)
  updateSession(interrupted, "one", "session.execution.interrupted", 2)
  assert.equal(getDeviceState(interrupted, 2), "IDLE")
})

test("a new execution clears a pending completion indication", () => {
  const tracker = createStateTracker()
  updateSession(tracker, "one", "session.execution.succeeded", 10, 100)
  updateSession(tracker, "two", "session.execution.started", 11)

  assert.equal(getDeviceState(tracker, 12), "WORKING")
})
