import { Array as Arr, Effect, FileSystem, Option, Schema, type PlatformError } from "effect"
import { App } from "../shared/brief.ts"
import { hasCaptions, type Captions } from "../shared/captions.ts"
import { Face } from "../shared/face.ts"
import { Noise } from "../shared/noise.ts"
import { visualKey, type Shown } from "../shared/inserts.ts"
import { Covered, type FaceCover } from "../shared/face-cover.ts"
import { APP_FILE_NAME, Levelling, Sheet, VideoColour, type PictureSide } from "../shared/reel.ts"
import { opensDownload, PlacesCheck, ReelChecks, TextsCheck } from "../shared/reel-checks.ts"
import { frameName } from "./reel-sheet.ts"
import { Frame, Push } from "../shared/timeline.ts"

export const Colour = Schema.Struct({ videos: Schema.Array(VideoColour), joins: Schema.Int })
export type Colour = typeof Colour.Type

export const ShownInsert = Schema.Struct({ picture: Schema.String, start: Schema.Finite, end: Schema.Finite })
export type ShownInsert = typeof ShownInsert.Type

export const PartRecord = Schema.Struct({ video: Schema.String, start: Schema.Finite, frames: Schema.Int, frame: Schema.optionalKey(Frame), pushes: Schema.optionalKey(Schema.Array(Push)) })

export const CropWindow = Schema.Struct({ video: Schema.String, left: Schema.NullOr(Schema.Finite) })
export type CropWindow = typeof CropWindow.Type

const AppFile = Schema.Struct({ app: App, video: Schema.String })
type AppFile = typeof AppFile.Type

const recordFields = {
  made: Schema.String,
  parts: Schema.Array(PartRecord),
  crops: Schema.optionalKey(Schema.Array(CropWindow)),
  colour: Schema.optionalKey(Colour),
  inserts: Schema.Array(ShownInsert).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  captions: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
  face: Face.pipe(Schema.withDecodingDefaultKey(Effect.succeed("off" as const))),
  noise: Noise.pipe(Schema.withDecodingDefaultKey(Effect.succeed("off" as const))),
  levelling: Schema.optionalKey(Levelling),
  buildChecks: Schema.optionalKey(ReelChecks),
  sheets: Schema.Array(Sheet)
}
export const Record = Schema.Struct({ ...recordFields, files: Schema.NonEmptyArray(AppFile) })
export type Record = typeof Record.Type
export const encodeRecord = Schema.encodeEffect(Schema.fromJsonString(Record))

const ChecksWithoutLengthApps = Schema.Struct({ texts: TextsCheck, places: PlacesCheck, length: Schema.Struct({ id: Schema.Literal("length"), seconds: Schema.Finite }) })
const SheetWithoutFaceState = Schema.Struct({ app: App, frames: Schema.Array(Schema.Finite), covered: Schema.optionalKey(Schema.Array(Covered)) })
const storedFields = {
  ...recordFields,
  buildChecks: Schema.optionalKey(Schema.Union([ReelChecks, ChecksWithoutLengthApps])).pipe(Schema.catchDecoding(() => Effect.succeedNone)),
  sheets: Schema.Array(Schema.Union([Sheet, SheetWithoutFaceState])).pipe(Schema.withDecodingDefaultKey(Effect.succeed([])))
}
const StoredRecord = Schema.Struct({ ...storedFields, files: Schema.NonEmptyArray(AppFile) })
const OneFileRecord = Schema.Struct({ ...storedFields, video: Schema.String })
const decodeStored = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Union([StoredRecord, OneFileRecord])))
type Stored = typeof StoredRecord.Type

// The checks ran for the apps the reel was built for, so those apps are the ones its length and loudness rows name.
const checksOf = (checks: NonNullable<Stored["buildChecks"]>, files: Record["files"]): ReelChecks => {
  if ("loudness" in checks) return checks
  const apps = Arr.map(files, (file) => file.app)
  return { ...checks, length: { ...checks.length, apps }, loudness: { id: "loudness", apps } }
}

// A sheet without a face state could not tell a reel with no face from one whose face the buttons leave clear.
const faceOf = (sheet: Stored["sheets"][number]): FaceCover => {
  if ("face" in sheet) return sheet.face
  if (sheet.covered === undefined) return { state: "failed" }
  return sheet.covered.length === 0 ? { state: "clear-or-no-face" } : { state: "seen", covered: sheet.covered }
}

const recordFrom = (stored: Omit<Stored, "files">, files: Record["files"]): Record => {
  const { buildChecks, sheets, ...rest } = stored
  const upgraded = { ...rest, files, sheets: sheets.map((sheet) => ({ app: sheet.app, frames: sheet.frames, face: faceOf(sheet) })) }
  return buildChecks === undefined ? upgraded : { ...upgraded, buildChecks: checksOf(buildChecks, files) }
}

// A reel built before one file per app holds its one file, fitted to Instagram.
const decodeRecord = (text: string): Record | undefined => Option.match(decodeStored(text), {
  onNone: () => undefined,
  onSome: (stored) => {
    if ("files" in stored) return recordFrom(stored, stored.files)
    const { video, ...rest } = stored
    return recordFrom(rest, [{ app: "Instagram", video }])
  }
})

export type ReelVersion = "after" | "before"

export const recorded = (inserts: ReadonlyArray<Shown>): ReadonlyArray<ShownInsert> =>
  inserts.map((one) => ({ picture: visualKey(one.visual), start: Number(one.start.toFixed(4)), end: Number(one.end.toFixed(4)) }))

export const captionsKey = (captions: Captions): string => hasCaptions(captions) ? String(Bun.hash(JSON.stringify(captions))) : ""

export const sameInserts = (left: ReadonlyArray<ShownInsert>, right: ReadonlyArray<ShownInsert>): boolean =>
  JSON.stringify(left) === JSON.stringify(right)

export const reelPlaces = (dir: string): { readonly record: string; readonly work: string; readonly video: (name: string) => string } => ({
  record: `${dir}/reel/reel.json`,
  work: `${dir}/reel/work`,
  video: (name: string) => `${dir}/reel/${name}`
})

const stemOf = (made: string): string => `reel-${made.replace(/:/g, "-")}`

export const videoOf = (made: string, app: App): string => `${stemOf(made)}-${APP_FILE_NAME[app]}.mp4`

export const workVideoOf = (work: string, app: App): string => `${work}/reel-${APP_FILE_NAME[app]}.mp4`

export const beforeOf = (made: string): string => `before-${made.replace(/:/g, "-")}.mp4`

export const pictureName = (join: number, side: PictureSide): string => `join-${join}-${side}.jpg`

export const pictureOf = (made: string, join: number, side: PictureSide): string => `${stemOf(made)}-${pictureName(join, side)}`

export const frameOf = (made: string, app: App, index: number): string => `${stemOf(made)}-${frameName(app, index)}`

export const recordOf = Effect.fnUntraced(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  const place = reelPlaces(dir)
  if (!(yield* fs.exists(place.record))) return undefined
  return decodeRecord(yield* fs.readFileString(place.record))
})

export const publishedReel = Effect.fnUntraced(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  const record = yield* recordOf(dir)
  if (record === undefined) return undefined
  const targets = Arr.map(record.files, (file) => ({ app: file.app, target: reelPlaces(dir).video(file.video) }))
  for (const { target } of targets) if (!(yield* fs.exists(target))) return undefined
  return { targets, record } as const
})

export const hasPublishedReel = (dir: string): Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.map(publishedReel(dir), (reel) => reel !== undefined)

export const builtFace = Effect.fnUntraced(function*(dir: string) {
  return (yield* publishedReel(dir))?.record.face
})

const builtFileAt = Effect.fnUntraced(function*(dir: string, name: string) {
  const fs = yield* FileSystem.FileSystem
  const target = reelPlaces(dir).video(name)
  if (!(yield* fs.exists(target))) return undefined
  return target
})

// With no app named, the first app's file answers, as the page that shows one file asks.
export const reelVideoAt = Effect.fnUntraced(function*(dir: string, made: string, version: ReelVersion, app: App | undefined) {
  if (version === "before") return yield* builtFileAt(dir, beforeOf(made))
  const record = yield* recordOf(dir)
  if (record?.made !== made) return undefined
  const file = app === undefined ? record.files[0] : record.files.find((one) => one.app === app)
  return file === undefined ? undefined : yield* builtFileAt(dir, file.video)
})

export const reelDownloadAt = Effect.fnUntraced(function*(dir: string, made: string, app: App | undefined) {
  const reel = yield* publishedReel(dir)
  if (reel === undefined || reel.record.made !== made) return { state: "missing" } as const
  const file = app === undefined ? reel.targets[0] : reel.targets.find((one) => one.app === app)
  if (file === undefined) return { state: "missing" } as const
  return opensDownload(reel.record.buildChecks) ? { state: "ready", target: file.target } as const : { state: "closed" } as const
})

export interface SheetFrame {
  readonly made: string
  readonly app: App
  readonly index: number
}

export const reelFrameAt = (dir: string, frame: SheetFrame): ReturnType<typeof builtFileAt> =>
  builtFileAt(dir, frameOf(frame.made, frame.app, frame.index))

export interface Picture {
  readonly made: string
  readonly join: number
  readonly side: PictureSide
}

export const reelPictureAt = Effect.fnUntraced(function*(dir: string, picture: Picture) {
  return yield* builtFileAt(dir, pictureOf(picture.made, picture.join, picture.side))
})
