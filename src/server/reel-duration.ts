import { Array as Arr, Data, Effect, FileSystem, Option, Schema } from "effect"
import type { App } from "../shared/brief.ts"
import { DurationSeconds, markOf, type PublishedChecks } from "../shared/reel-checks.ts"
import { tool } from "./media-jobs.ts"

export class ExportTooLong extends Data.TaggedError("ExportTooLong")<{ readonly length: PublishedChecks["length"] }> {}

const Probe = Schema.fromJsonString(Schema.Struct({
  format: Schema.Struct({ duration: Schema.FiniteFromString.pipe(Schema.decodeTo(DurationSeconds)) })
}))
const decodeProbe = Schema.decodeUnknownEffect(Probe)

const measureDuration = Effect.fnUntraced(function*(file: string) {
  const output = yield* tool("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "json", file], [])
  return (yield* decodeProbe(output)).format.duration
})

export const checkedExports = Effect.fnUntraced(function*(exports: Arr.NonEmptyReadonlyArray<{ readonly app: App; readonly to: string }>) {
  const files = yield* Effect.all(Arr.map(exports, ({ app, to }) =>
    Effect.map(measureDuration(to), (seconds) => ({ app, seconds }))))
  const length = { id: "length", files } satisfies PublishedChecks["length"]
  if (markOf(length) === "fail") return yield* new ExportTooLong({ length })
  return files
})

const cache = new Map<string, ReturnType<typeof readDuration>>()
const CACHE_LIMIT = 256

function readDuration(file: string) {
  return measureDuration(file).pipe(
    Effect.tapError((error) => Effect.logWarning("the retained reel duration could not be read", error)),
    Effect.orElseSucceed(() => undefined)
  )
}

export const retainedDuration = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const info = yield* fs.stat(file)
  const key = JSON.stringify([file, String(info.size), Option.getOrUndefined(info.ino), Option.getOrUndefined(info.mtime)])
  const remembered = cache.get(key)
  if (remembered !== undefined) return yield* remembered
  const read = yield* Effect.cached(readDuration(file))
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next()
    if (!oldest.done) cache.delete(oldest.value)
  }
  cache.set(key, read)
  return yield* read
})
