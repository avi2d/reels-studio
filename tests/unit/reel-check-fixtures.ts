import { Array as Arr } from "effect"
import type { App } from "../../src/shared/brief.ts"
import type { PublishedChecks, ReelChecks } from "../../src/shared/reel-checks.ts"

export const PASSING = {
  texts: { id: "texts", state: "inside", apps: ["Instagram"] },
  places: { id: "places", open: 0 },
  length: { id: "length", seconds: 7, apps: ["Instagram"] },
  loudness: { id: "loudness", apps: ["Instagram"] }
} satisfies ReelChecks

export const publishedAt = (seconds: number, ...apps: [App, ...Array<App>]): PublishedChecks => ({
  texts: { ...PASSING.texts, apps },
  places: PASSING.places,
  length: { id: "length", files: Arr.map(apps, (app) => ({ app, seconds })) },
  loudness: { id: "loudness", apps }
})
