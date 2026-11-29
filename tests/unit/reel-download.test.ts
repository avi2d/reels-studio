import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { BunServices } from "@effect/platform-bun"
import { Effect } from "effect"
import { readReel } from "../../src/server/reel.ts"
import { reelDownloadAt, reelVideoAt } from "../../src/server/reel-record.ts"
import { APPS } from "../../src/shared/brief.ts"
import { NO_CAPTIONS } from "../../src/shared/captions.ts"
import type { Levelling } from "../../src/shared/reel.ts"
import type { ReelChecks } from "../../src/shared/reel-checks.ts"
import { PASSING } from "./reel-check-fixtures.ts"

const made = "2026-01-01T00:00:00.000Z"
const levelling = {
  before: -15, after: { lufs: -14, lra: 2, truePeak: -2 },
  series: { before: [], after: [] }, passages: []
} satisfies Levelling

const checkAt = (seconds: number): ReelChecks => ({ ...PASSING, length: { ...PASSING.length, seconds } })
const storedBefore = (seconds: number) => ({ texts: PASSING.texts, places: PASSING.places, length: { id: "length", seconds } })

const read = async (file: { seconds: number; buildChecks?: unknown; loudnessPart?: string; sheets?: unknown; levelling: Levelling }, current: number) => {
  await mkdir("node_modules/.cache", { recursive: true })
  const dir = await mkdtemp("node_modules/.cache/reel-download-")
  try {
    await mkdir(`${dir}/reel`)
    const { seconds, ...checks } = file
    await writeFile(`${dir}/reel/reel.json`, JSON.stringify({
      ...checks, made,
      files: [{ app: "Instagram", video: "file.mp4", seconds }],
      parts: [{ video: "take.mov", start: 0, frames: seconds * 30 }]
    }))
    const published = `${dir}/reel/file.mp4`
    await writeFile(published, "published")
    const cut = { clips: [{ video: "take.mov", block: "current", start: 0, end: current }], captions: NO_CAPTIONS, inserts: [] }
    const result = await Effect.runPromise(Effect.all({
      view: readReel(dir, cut, APPS, { state: "idle" }, checkAt(current)),
      download: reelDownloadAt(dir, made, undefined),
      playback: reelVideoAt(dir, made, "after", "Instagram")
    }).pipe(Effect.provide(BunServices.layer)))
    return { ...result, published }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test("a checked 2:50 file stays downloadable after the current cut grows to 3:10", async () => {
  const { view, download } = await read({ seconds: 170, buildChecks: storedBefore(170), levelling }, 190)
  expect(view.file?.fresh).toBe(false)
  expect(view.file?.checks?.length.files[0].seconds).toBe(170)
  expect(view.checks.length.seconds).toBe(190)
  expect(download.state).toBe("ready")
})

test("a passing edit does not unlock the download of a legacy 3:30 build", async () => {
  const { view, download } = await read({ seconds: 210, levelling }, 170)
  expect(view.file?.seconds).toBe(210)
  expect(view.file?.checks).toBeUndefined()
  expect(download.state).toBe("closed")
})

test("build checks without app data do not hide the published video or open its download", async () => {
  const buildChecks = { ...checkAt(170), texts: { id: "texts", state: "inside" } }
  const { view, download, playback, published } = await read({ seconds: 170, buildChecks, levelling }, 170)
  expect(view.file?.made).toBe(made)
  expect(view.file?.checks).toBeUndefined()
  expect(playback).toBe(published)
  expect(download.state).toBe("closed")
})

test("a checked file stored before per-app loudness keeps its download open, not closed by an app loudness target", async () => {
  const loud = { ...levelling, after: { lufs: -8, lra: 2, truePeak: -2 }, series: { before: [], after: [-14, -14, -8, -8] } }
  const { view, download } = await read({ seconds: 2, buildChecks: storedBefore(2), levelling: loud, loudnessPart: "original" }, 2)
  expect(view.file?.checks?.loudness).toEqual({ id: "loudness", apps: ["Instagram"] })
  expect(view.file?.checks?.length).toEqual({ id: "length", files: [{ app: "Instagram", seconds: 2 }] })
  expect(download.state).toBe("ready")
})

test("an old sheet is read as a failed check or an unknown face, not as a face the buttons leave clear", async () => {
  const sheets = [
    { app: "Instagram", frames: [1] },
    { app: "TikTok", frames: [1], covered: [] },
    { app: "YouTube Shorts", frames: [1], covered: [{ from: 0.5, to: 1.5 }] }
  ]
  const { view, playback, published, download } = await read({ seconds: 2, buildChecks: checkAt(2), sheets, levelling }, 2)
  expect(view.file?.sheets.map((sheet) => sheet.face)).toEqual([
    { state: "failed" },
    { state: "clear-or-no-face" },
    { state: "seen", covered: [{ from: 0.5, to: 1.5 }] }
  ])
  expect(playback).toBe(published)
  expect(download.state).toBe("ready")
})
