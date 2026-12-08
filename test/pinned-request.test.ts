import assert from "node:assert/strict"
import { createHash, X509Certificate } from "node:crypto"
import { readFile } from "node:fs/promises"
import https from "node:https"
import net from "node:net"
import { once } from "node:events"
import test from "node:test"
import { requestPinned } from "../src/device-client.js"

const certificatePath = new URL("./fixtures/device-test-cert.pem", import.meta.url)
const keyPath = new URL("./fixtures/device-test-key.pem", import.meta.url)

async function startTestServer(
  handler: (request: import("node:http").IncomingMessage, response: import("node:http").ServerResponse) => void,
) {
  const [cert, key] = await Promise.all([readFile(certificatePath), readFile(keyPath)])
  const certificate = new X509Certificate(cert)
  const fingerprint = createHash("sha256").update(certificate.raw).digest("hex")
  const server = https.createServer({ cert, key }, handler)
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address === "object")
  return {
    fingerprint,
    url: `https://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    }),
  }
}

test("sends authenticated device requests only after TLS certificate pin validation", async () => {
  let authorized = ""
  let body = ""
  const server = await startTestServer((request, response) => {
    authorized = request.headers.authorization ?? ""
    request.on("data", (chunk) => { body += String(chunk) })
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify({ ok: true }))
    })
  })

  try {
    const response = await requestPinned({
      url: server.url,
      path: "/api/state",
      method: "POST",
      certificateFingerprint: server.fingerprint,
      credential: "opaque-token",
      body: { state: "WORKING" },
    })
    assert.deepEqual(response, { ok: true })
    assert.equal(authorized, "Bearer opaque-token")
    assert.equal(body, JSON.stringify({ state: "WORKING" }))
  } finally {
    await server.close()
  }
})

test("rejects a mismatched TLS pin before sending a request", async () => {
  let received = false
  const server = await startTestServer((_request, response) => {
    received = true
    response.writeHead(200)
    response.end("{}")
  })

  try {
    await assert.rejects(
      requestPinned({
        url: server.url,
        path: "/api/device",
        method: "GET",
        certificateFingerprint: "00".repeat(32),
      }),
      /fingerprint mismatch/,
    )
    assert.equal(received, false)
  } finally {
    await server.close()
  }
})

test("bounds the TLS handshake with the configured request timeout", async () => {
  const sockets = new Set<net.Socket>()
  const server = net.createServer((socket) => {
    sockets.add(socket)
    socket.on("close", () => sockets.delete(socket))
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address === "object")

  const result = requestPinned({
    url: `https://127.0.0.1:${address.port}`,
    path: "/api/device",
    method: "GET",
    certificateFingerprint: "ab".repeat(32),
    timeoutMs: 50,
  }).then(() => "resolved", (error: Error) => error.message)

  try {
    const outcome = await Promise.race([
      result,
      new Promise<string>((resolve) => setTimeout(() => resolve("hung"), 250)),
    ])
    assert.match(outcome, /timed out/)
  } finally {
    for (const socket of sockets) socket.destroy()
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
  }
})
