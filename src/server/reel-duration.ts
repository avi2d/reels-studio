import { Array as Arr, Cache, Data, Effect, Exit, FileSystem, Option, Schema } from "effect"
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

class RetainedFile extends Data.Class<{
  readonly file: string
  readonly size: string
  readonly ino: number | undefined
  readonly mtime: number | undefined
}> {}

const makeDurations = Cache.makeWith(
  ({ file }: RetainedFile) => measureDuration(file).pipe(
    Effect.tapError((error) => Effect.logWarning("the retained reel duration could not be read", error))
  ),
  {
    capacity: 256,
    timeToLive: (exit) => Exit.isSuccess(exit) ? "Infinity" : "10 seconds",
    requireServicesAt: "lookup"
  }
)
let durations: Effect.Success<typeof makeDurations> | undefined
const retainedDurations = Effect.suspend(() =>
  durations === undefined ? Effect.map(makeDurations, (made) => durations ??= made) : Effect.succeed(durations))

export const retainedDuration = Effect.fnUntraced(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const info = yield* fs.stat(file)
  const key = new RetainedFile({
    file,
    size: String(info.size),
    ino: Option.getOrUndefined(info.ino),
    mtime: Option.getOrUndefined(info.mtime)?.getTime()
  })
  return yield* Cache.get(yield* retainedDurations, key).pipe(Effect.orElseSucceed(() => undefined))
})
