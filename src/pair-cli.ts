#!/usr/bin/env node
import { createInterface } from "node:readline/promises"
import { stdin, stdout } from "node:process"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { createCredentialStore } from "./credential-store.js"
import { requestPinned } from "./device-client.js"
import { pairDevice } from "./pairing.js"

export interface PairingCLIOptions {
  url: string
  deviceID: string
  certificateFingerprint: string
}

export function parsePairingArgs(args: string[]): PairingCLIOptions {
  const values = new Map<string, string>()
  const known = new Set(["--url", "--device-id", "--fingerprint"])

  for (let index = 0; index < args.length; index += 1) {
    const key = args[index]
    if (!key || !known.has(key)) throw new Error(`Unknown argument: ${key ?? ""}`)
    if (values.has(key)) throw new Error(`Duplicate argument: ${key}`)
    const value = args[index + 1]
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${key}`)
    values.set(key, value)
    index += 1
  }

  const url = values.get("--url")
  const deviceID = values.get("--device-id")
  const certificateFingerprint = values.get("--fingerprint")
  if (!url || !deviceID || !certificateFingerprint) {
    throw new Error("Usage requires --url, --device-id, and --fingerprint")
  }

  return { url, deviceID, certificateFingerprint }
}

export async function runPairingCLI(args: string[]): Promise<void> {
  const options = parsePairingArgs(args)
  const terminal = createInterface({ input: stdin, output: stdout })
  let pairingCode: string
  try {
    pairingCode = (await terminal.question("Enter the six-digit device pairing code: ")).trim()
  } finally {
    terminal.close()
  }

  await pairDevice({
    ...options,
    pairingCode,
    credentials: createCredentialStore(),
    request: requestPinned,
  })
  console.log(`Paired ${options.deviceID}; credential saved in the system keyring.`)
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : ""
if (invokedPath && pathToFileURL(invokedPath).href === import.meta.url) {
  void runPairingCLI(process.argv.slice(2)).catch(() => {
    console.error("Pairing failed. Check the HTTPS URL, fingerprint, physical confirmation, and system keyring.")
    process.exitCode = 1
  })
}
