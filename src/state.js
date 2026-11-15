export const SessionStates = Object.freeze({
  WORKING: "WORKING",
  WAITING: "WAITING",
  ERROR: "ERROR",
})

export const DONE_GRACE_MS = 1800
export const ERROR_GRACE_MS = 1800

export function updateSessionState(
  sessions,
  sessionID,
  eventType,
  now,
  doneGraceMs = DONE_GRACE_MS,
  errorGraceMs = ERROR_GRACE_MS,
) {
  let doneUntil = 0
  let errorUntil = 0

  switch (eventType) {
    case "session.execution.started":
      sessions.set(sessionID, SessionStates.WORKING)
      break
    case "permission.asked":
      sessions.set(sessionID, SessionStates.WAITING)
      break
    case "permission.replied":
      if (sessions.has(sessionID)) sessions.set(sessionID, SessionStates.WORKING)
      break
    case "session.execution.failed":
      sessions.set(sessionID, SessionStates.ERROR)
      errorUntil = now + errorGraceMs
      break
    case "session.execution.succeeded":
      sessions.delete(sessionID)
      doneUntil = now + doneGraceMs
      break
    case "session.execution.interrupted":
    case "session.idle":
      sessions.delete(sessionID)
      break
  }

  return { doneUntil, errorUntil }
}

export function selectLedState(sessions, doneUntil, now, errorUntil = 0) {
  const states = [...sessions.values()]
  if (states.includes(SessionStates.ERROR) || errorUntil > now) return "ERROR"
  if (states.includes(SessionStates.WAITING)) return "WAITING"
  if (states.includes(SessionStates.WORKING)) return "WORKING"
  if (doneUntil > now) return "DONE"
  return "IDLE"
}

export function getEventSessionID(event) {
  return event?.data?.sessionID
    ?? event?.properties?.sessionID
    ?? event?.properties?.info?.sessionID
    ?? event?.sessionID
    ?? null
}
