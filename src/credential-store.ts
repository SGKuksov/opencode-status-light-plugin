import { AsyncEntry } from "@napi-rs/keyring"

const KEYRING_SERVICE = "opencode-status-light"

interface KeyringEntry {
  getPassword(): string | null | Promise<string | null>
  setPassword(password: string): void | Promise<void>
  deletePassword(): unknown
}

export interface CredentialStore {
  get(deviceID: string): Promise<string | undefined>
  set(deviceID: string, credential: string): Promise<void>
  delete(deviceID: string): Promise<void>
}

type EntryFactory = (deviceID: string) => KeyringEntry

function validateDeviceID(deviceID: string): string {
  const normalized = deviceID.trim()
  if (!normalized) throw new Error("A device ID is required for credential storage")
  return normalized
}

export function createCredentialStore(
  makeEntry: EntryFactory = (deviceID) => new AsyncEntry(
    KEYRING_SERVICE,
    deviceID,
    { linux: { store: "secret-service" } },
  ),
): CredentialStore {
  return {
    async get(deviceID) {
      const password = await makeEntry(validateDeviceID(deviceID)).getPassword()
      return password || undefined
    },
    async set(deviceID, credential) {
      const normalized = validateDeviceID(deviceID)
      if (!credential.trim()) throw new Error("A non-empty credential is required")
      await makeEntry(normalized).setPassword(credential)
    },
    async delete(deviceID) {
      await makeEntry(validateDeviceID(deviceID)).deletePassword()
    },
  }
}
