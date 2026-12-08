import { Plugin } from "@opencode/plugin"
import { setupStatusLight } from "./status-light.js"

export default Plugin.define({
  id: "opencode-status-light",
  setup(ctx) {
    return setupStatusLight(ctx)
  },
})
