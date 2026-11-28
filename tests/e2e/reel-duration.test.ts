import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { TestClock } from "effect/testing"
import { readReel } from "../../src/server/reel.ts"
import { checkedExports } from "../../src/server/reel-duration.ts"
import { reelDownloadAt, reelVideoAt } from "../../src/server/reel-record.ts"
import { NO_CAPTIONS } from "../../src/shared/captions.ts"
import { PASSING } from "../unit/reel-check-fixtures.ts"

const made = "2026-01-01T00:00:00.000Z"
const before = { ...PASSING, length: { ...PASSING.length, seconds: 180, apps: ["Instagram", "YouTube Shorts"] } } as const
const cut = { clips: [], captions: NO_CAPTIONS, inserts: [] }
const run = <A, E>(work: Effect.Effect<A, E, BunServices.BunServices>) =>
  Effect.runPromise(Effect.provide(work, BunServices.layer))

const exportTo = async (path: string, audio: "180" | "180.01") => {
  const output = Bun.spawn([
    "ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin",
    "-f", "lavfi", "-i", "color=c=black:s=16x16:r=1:d=180",
    "-f", "lavfi", "-i", `anullsrc=r=48000:cl=mono:d=${audio}`, "-c:v", "libx264", "-c:a", "aac", path
  ], { stderr: "pipe" })
  const [status, error] = await Promise.all([output.exited, new Response(output.stderr).text()])
  if (status !== 0) throw new Error(error)
}

test("the retained published Shorts duration comes from its own container, not the stored cut or the other app", async () => {
  await mkdir("node_modules/.cache", { recursive: true })
  const dir = await mkdtemp("node_modules/.cache/retained-duration-")
  const shorts = `${dir}/reel/shorts.mp4`
  const instagram = `${dir}/reel/instagram.mp4`
  try {
    await mkdir(`${dir}/reel`)
    await exportTo(shorts, "180")
    await exportTo(instagram, "180.01")
    await writeFile(`${dir}/reel/reel.json`, JSON.stringify({
      made,
      parts: [{ video: "take.mov", start: 0, frames: 5400 }],
      files: [{ app: "Instagram", video: "instagram.mp4" }, { app: "YouTube Shorts", video: "shorts.mp4" }],
      buildChecks: { ...before, texts: { ...before.texts, apps: ["Instagram", "YouTube Shorts"] } }
    }))
    const view = () => run(readReel(dir, cut, ["Instagram", "YouTube Shorts"], { state: "idle" }, before))
    const download = () => run(reelDownloadAt(dir, made, "YouTube Shorts"))
    expect((await view()).file?.checks?.length.files).toEqual([
      { app: "Instagram", seconds: 180.01 }, { app: "YouTube Shorts", seconds: 180 }
    ])
    expect(await download()).toEqual({ state: "ready", target: shorts })
    await rm(shorts)
    await exportTo(shorts, "180.01")
    expect((await view()).file?.checks?.length.files[1]).toEqual({ app: "YouTube Shorts", seconds: 180.01 })
    expect(await download()).toEqual({ state: "closed" })
    expect(await run(reelVideoAt(dir, made, "after", "YouTube Shorts"))).toBe(shorts)
    const newExport = await run(Effect.result(checkedExports([{ app: "YouTube Shorts", to: shorts }])))
    expect(newExport).toMatchObject({ _tag: "Failure", failure: { _tag: "ExportTooLong" } })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 15000)

test("a retained duration probe that fails once does not keep the download closed, and a good reading is not probed again", async () => {
  await mkdir("node_modules/.cache", { recursive: true })
  const dir = await mkdtemp("node_modules/.cache/retained-duration-retry-")
  const shorts = `${dir}/reel/shorts.mp4`
  let probes = 0
  const failsOnce = Layer.effect(ChildProcessSpawner.ChildProcessSpawner, Effect.map(ChildProcessSpawner.ChildProcessSpawner, (real) =>
    ChildProcessSpawner.make((command) => Effect.suspend(() => {
      probes += 1
      return real.spawn(probes === 1 ? ChildProcess.make("sh", ["-c", "exit 75"]) : command)
    }))))
  try {
    await mkdir(`${dir}/reel`)
    await exportTo(shorts, "180")
    await writeFile(`${dir}/reel/reel.json`, JSON.stringify({
      made,
      parts: [{ video: "take.mov", start: 0, frames: 5400 }],
      files: [{ app: "YouTube Shorts", video: "shorts.mp4" }],
      buildChecks: { ...before, texts: { ...before.texts, apps: ["YouTube Shorts"] } }
    }))
    const download = Effect.map(reelDownloadAt(dir, made, "YouTube Shorts"), (answer) => ({ answer, probes }))
    const polls = await run(Effect.gen(function*() {
      const failed = yield* download
      const cooling = yield* download
      yield* TestClock.adjust("1 minute")
      const recovered = yield* download
      const remembered = yield* download
      return [failed, cooling, recovered, remembered]
    }).pipe(Effect.provide(Layer.mergeAll(failsOnce, TestClock.layer()))))
    expect(polls).toEqual([
      { answer: { state: "closed" }, probes: 1 },
      { answer: { state: "closed" }, probes: 1 },
      { answer: { state: "ready", target: shorts }, probes: 2 },
      { answer: { state: "ready", target: shorts }, probes: 2 }
    ])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 15000)
