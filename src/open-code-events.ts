import type { SessionEventType } from "./state.js"

export const OPEN_CODE_EVENT_TYPES = [
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.idle",
  "permission.asked",
  "permission.replied",
] as const

export interface SessionEvent {
  type: SessionEventType
  sessionID: string
}

const supportedEvents = new Set<string>(OPEN_CODE_EVENT_TYPES)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

export function readSessionEvent(event: unknown): SessionEvent | undefined {
  if (!isRecord(event) || typeof event.type !== "string" || !supportedEvents.has(event.type)) {
    return undefined
  }

  if (!isRecord(event.data) || typeof event.data.sessionID !== "string") return undefined
  const sessionID = event.data.sessionID.trim()
  if (!sessionID) return undefined

  return { type: event.type as SessionEventType, sessionID }
}
