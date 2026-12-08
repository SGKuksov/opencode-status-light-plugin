import assert from "node:assert/strict"
import test from "node:test"
import { createCredentialStore } from "../src/credential-store.js"

test("stores opaque credentials by device ID and can retrieve or delete them", async () => {
  const entries = new Map<string, string>()
  const store = createCredentialStore((deviceID) => ({
    getPassword: () => entries.get(deviceID) ?? null,
    setPassword: (password) => { entries.set(deviceID, password) },
    deletePassword: () => { entries.delete(deviceID) },
  }))

  await store.set("device-1", "opaque-secret")
  assert.equal(await store.get("device-1"), "opaque-secret")
  await store.delete("device-1")
  assert.equal(await store.get("device-1"), undefined)
})

test("rejects empty IDs and credentials", async () => {
  const store = createCredentialStore(() => ({
    getPassword: () => null,
    setPassword: () => {},
    deletePassword: () => {},
  }))

  await assert.rejects(store.set(" ", "secret"), /device ID/)
  await assert.rejects(store.set("device-1", " "), /credential/)
})

test("fails closed when the operating system keyring is unavailable", async () => {
  const store = createCredentialStore(() => {
    throw new Error("keyring unavailable")
  })

  await assert.rejects(store.get("device-1"), /keyring unavailable/)
})
