import { Plugin } from "@opencode/plugin"
import { SerialPort } from "serialport"
import { getEventSessionID, selectLedState, updateSessionState } from "./state.js"

const EVENT_TYPES = [
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.idle",
  "permission.asked",
  "permission.replied",
]

function log(ctx, message, error) {
  const detail = error instanceof Error ? error.message : String(error)
  console.error(`[opencode-status-light] ${message}${error ? `: ${detail}` : ""}`)
  if (ctx?.app?.version) console.error(`[opencode-status-light] OpenCode ${ctx.app.version}`)
}

export default Plugin.define({
  id: "opencode-status-light",
  setup(ctx) {
    const options = ctx.options ?? {}
    const portPath = typeof options.port === "string" ? options.port.trim() : ""
    const baudRate = Number.isInteger(options.baudRate) ? options.baudRate : 115200
    const doneGraceMs = Number.isInteger(options.doneGraceMs) ? options.doneGraceMs : 1800

    if (!portPath) {
      log(ctx, "configure a serial port with plugin option `port`")
      return
    }
    if (baudRate < 1 || doneGraceMs < 450) {
      log(ctx, "invalid baudRate or doneGraceMs plugin option")
      return
    }

    const sessions = new Map()
    let doneUntil = 0
    let errorUntil = 0
    let lastCommand = ""
    let portReady = false
    let disposed = false
    const controller = new AbortController()
    const serial = new SerialPort({ path: portPath, baudRate, autoOpen: false })

    const sendState = () => {
      if (!portReady || serial.destroyed) return
      const command = selectLedState(sessions, doneUntil, Date.now(), errorUntil)
      if (command === lastCommand) return
      lastCommand = command
      serial.write(`${command}\n`, (error) => {
        if (error) {
          lastCommand = ""
          log(ctx, `failed to write ${command} to ${portPath}`, error)
        }
      })
    }

    serial.on("error", (error) => {
      if (!disposed) log(ctx, `serial port ${portPath} error`, error)
    })
    serial.open((error) => {
      if (error) {
        if (!disposed) log(ctx, `cannot open serial port ${portPath}`, error)
        return
      }
      if (disposed) {
        serial.close()
        return
      }
      portReady = true
      sendState()
    })

    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({ types: EVENT_TYPES, signal: controller.signal })) {
          const type = event.type
          const sessionID = getEventSessionID(event)
          if (!sessionID) continue
          const result = updateSessionState(sessions, sessionID, type, Date.now(), doneGraceMs)
          if (result.doneUntil) doneUntil = result.doneUntil
          if (result.errorUntil) errorUntil = result.errorUntil
          if (type === "session.execution.started") {
            doneUntil = 0
            errorUntil = 0
          }
          sendState()
        }
      } catch (error) {
        if (!controller.signal.aborted) log(ctx, "event stream stopped", error)
      }
    })()

    const expiryTimer = setInterval(sendState, 100)
    return () => {
      controller.abort()
      clearInterval(expiryTimer)
      disposed = true
      portReady = false
      if (serial.isOpen) {
        serial.write("IDLE\n", () => serial.close())
      }
    }
  },
})
