import type { ReelChecks } from "../../src/shared/reel-checks.ts"

export const PASSING = {
  texts: { id: "texts", state: "inside", apps: ["Instagram"] },
  places: { id: "places", open: 0 },
  length: { id: "length", seconds: 7, apps: ["Instagram"] },
  loudness: { id: "loudness", apps: ["Instagram"] }
} satisfies ReelChecks
