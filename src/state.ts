export const DEVICE_STATES = ["WORKING", "WAITING", "ERROR", "DONE", "IDLE"] as const

export type DeviceState = (typeof DEVICE_STATES)[number]

export type SessionEventType =
  | "session.execution.started"
  | "session.execution.succeeded"
  | "session.execution.failed"
  | "session.execution.interrupted"
  | "session.idle"
  | "permission.asked"
  | "permission.replied"

type ActiveSessionState = "WORKING" | "WAITING" | "ERROR"

interface TrackedSession {
  state: ActiveSessionState
  expiresAt?: number
}

export interface StateTracker {
  sessions: Map<string, TrackedSession>
  doneUntil: number
}

const DEFAULT_DONE_GRACE_MS = 1800
const DEFAULT_ERROR_GRACE_MS = 1800

export function createStateTracker(): StateTracker {
  return { sessions: new Map(), doneUntil: 0 }
}

export function updateSession(
  tracker: StateTracker,
  sessionID: string,
  eventType: SessionEventType,
  now: number,
  doneGraceMs = DEFAULT_DONE_GRACE_MS,
  errorGraceMs = DEFAULT_ERROR_GRACE_MS,
): void {
  switch (eventType) {
    case "session.execution.started":
      tracker.sessions.set(sessionID, { state: "WORKING" })
      tracker.doneUntil = 0
      break
    case "permission.asked":
      tracker.sessions.set(sessionID, { state: "WAITING" })
      break
    case "permission.replied":
      if (tracker.sessions.has(sessionID)) tracker.sessions.set(sessionID, { state: "WORKING" })
      break
    case "session.execution.failed":
      tracker.sessions.set(sessionID, { state: "ERROR", expiresAt: now + errorGraceMs })
      break
    case "session.execution.succeeded":
      tracker.sessions.delete(sessionID)
      tracker.doneUntil = now + doneGraceMs
      break
    case "session.execution.interrupted":
    case "session.idle":
      tracker.sessions.delete(sessionID)
      break
  }
}

export function getDeviceState(tracker: StateTracker, now: number): DeviceState {
  const active = [...tracker.sessions.values()].filter(
    (session) => session.expiresAt === undefined || session.expiresAt > now,
  )
  const states = new Set(active.map((session) => session.state))

  if (states.has("ERROR")) return "ERROR"
  if (states.has("WAITING")) return "WAITING"
  if (states.has("WORKING")) return "WORKING"
  if (tracker.doneUntil > now) return "DONE"
  return "IDLE"
}
