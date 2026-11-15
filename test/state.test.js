import test from "node:test"
import assert from "node:assert/strict"
import { getEventSessionID, SessionStates, selectLedState, updateSessionState } from "../src/state.js"

test("any active session keeps the light working", () => {
  const sessions = new Map([["session-1", SessionStates.WORKING]])
  assert.equal(selectLedState(sessions, 0, 0), "WORKING")
})

test("error and waiting take precedence over work across sessions", () => {
  const sessions = new Map([
    ["working", SessionStates.WORKING],
    ["waiting", SessionStates.WAITING],
    ["error", SessionStates.ERROR],
  ])
  assert.equal(selectLedState(sessions, 0, 0), "ERROR")
  sessions.delete("error")
  assert.equal(selectLedState(sessions, 0, 0), "WAITING")
})

test("completed session is removed and done is shown for configured grace period", () => {
  const sessions = new Map([["session-1", SessionStates.WORKING]])
  const result = updateSessionState(sessions, "session-1", "session.execution.succeeded", 1000)
  assert.equal(result.doneUntil, 2800)
  assert.equal(selectLedState(sessions, result.doneUntil, 2000), "DONE")
  assert.equal(selectLedState(sessions, result.doneUntil, 2800), "IDLE")
})

test("brief idle after a failed execution does not hide the error immediately", () => {
  const sessions = new Map()
  const failed = updateSessionState(sessions, "session-1", "session.execution.failed", 1000)
  updateSessionState(sessions, "session-1", "session.idle", 1050)
  assert.equal(selectLedState(sessions, 0, failed.errorUntil - 1, failed.errorUntil), "ERROR")
  assert.equal(selectLedState(sessions, 0, failed.errorUntil, failed.errorUntil), "IDLE")
})

test("idle removes only the session that became idle", () => {
  const sessions = new Map([
    ["one", SessionStates.WORKING],
    ["two", SessionStates.WORKING],
  ])
  updateSessionState(sessions, "one", "session.idle", 1000)
  assert.equal(sessions.has("one"), false)
  assert.equal(sessions.has("two"), true)
})

test("extracts the V2 session ID from event data", () => {
  assert.equal(getEventSessionID({
    type: "session.execution.started",
    data: { sessionID: "session-v2" },
  }), "session-v2")
})
