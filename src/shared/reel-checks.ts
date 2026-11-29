import { Array as Arr, Schema } from "effect"
import { App } from "./brief.ts"

const UPLOAD_LIMIT_SECONDS = { Instagram: 20 * 60, TikTok: 60 * 60, "YouTube Shorts": 3 * 60 } as const satisfies Record<App, number>

const Part = Schema.optionalKey(Schema.String)
const CheckedApps = Schema.NonEmptyArray(App)

export const TextsCheck = Schema.Union([
  Schema.Struct({ id: Schema.Literal("texts"), state: Schema.Literals(["inside", "unmeasured"]), apps: CheckedApps }),
  Schema.Struct({ id: Schema.Literal("texts"), state: Schema.Literal("outside"), apps: CheckedApps, app: App, text: Schema.String, part: Part })
])
export type TextsCheck = typeof TextsCheck.Type

export const PlacesCheck = Schema.Struct({ id: Schema.Literal("places"), open: Schema.Int, part: Part })
export type PlacesCheck = typeof PlacesCheck.Type

export const DurationSeconds = Schema.Finite.check(Schema.isGreaterThan(0))

const PlannedLength = Schema.Struct({ id: Schema.Literal("length"), seconds: Schema.Finite, apps: CheckedApps })
const FinishedLength = Schema.Struct({
  id: Schema.Literal("length"),
  files: Schema.NonEmptyArray(Schema.Struct({ app: App, seconds: DurationSeconds }))
})
type FinishedLength = typeof FinishedLength.Type
type LengthCheck = typeof PlannedLength.Type | FinishedLength

const LoudnessCheck = Schema.Struct({ id: Schema.Literal("loudness"), apps: CheckedApps })
export const BuildEvidence = Schema.Struct({ texts: TextsCheck, places: PlacesCheck })
export type BuildEvidence = typeof BuildEvidence.Type
const checkFields = { ...BuildEvidence.fields, loudness: LoudnessCheck }

export const ReelChecks = Schema.Struct({ ...checkFields, length: PlannedLength })
export type ReelChecks = typeof ReelChecks.Type
export const PublishedChecks = Schema.Struct({ ...checkFields, length: FinishedLength })
export type PublishedChecks = typeof PublishedChecks.Type
export type Checks = ReelChecks | PublishedChecks

export const DOWNLOAD_CLOSED = "Скачать ролик можно, когда пройдены все проверки выше."

export type ReelCheck = Checks[keyof Checks]

export type Mark = "pass" | "fail" | "note"

const lengthsOf = (check: LengthCheck): FinishedLength["files"] =>
  "files" in check ? check.files : Arr.map(check.apps, (app) => ({ app, seconds: check.seconds }))

const tooLongFor = (check: LengthCheck) => lengthsOf(check).filter(({ app, seconds }) => seconds > UPLOAD_LIMIT_SECONDS[app])

export const markOf = (check: ReelCheck): Mark => {
  switch (check.id) {
    case "texts": return check.state === "inside" ? "pass" : "fail"
    case "places": return check.open === 0 ? "pass" : "fail"
    case "length": return tooLongFor(check).length === 0 ? "pass" : "fail"
    case "loudness": return "note"
  }
}

export const checkList = (checks: Checks): ReadonlyArray<ReelCheck> => [checks.texts, checks.places, checks.length, checks.loudness]

export const buildFailures = (checks: Checks): ReadonlyArray<ReelCheck> => checkList(checks).filter((check) => markOf(check) === "fail")

export const blocksBuild = (checks: Checks): boolean => buildFailures(checks).length > 0

export const opensDownload = (checks: PublishedChecks | undefined): boolean => checks !== undefined && !blocksBuild(checks)

const clock = (seconds: number, round: (value: number) => number = Math.round): string => {
  const whole = round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`
}

const appList = (apps: ReadonlyArray<App>): string =>
  apps.length < 2 ? apps.join("") : `${apps.slice(0, -1).join(", ")} и ${apps.at(-1)}`

const LIMIT_SENTENCE = {
  Instagram: `Instagram берёт ролики до ${clock(UPLOAD_LIMIT_SECONDS.Instagram)}.`,
  TikTok: `TikTok берёт ролики до ${clock(UPLOAD_LIMIT_SECONDS.TikTok)}.`,
  "YouTube Shorts": `Ролик длиннее ${clock(UPLOAD_LIMIT_SECONDS["YouTube Shorts"])} не подходит для YouTube Shorts.`
} as const satisfies Record<App, string>

const lengthSentence = (check: LengthCheck): string => {
  const lengths = lengthsOf(check)
  const over = tooLongFor(check)
  const round = over.length > 0 ? Math.ceil : Math.round
  const first = lengths[0].seconds
  const said = lengths.every(({ seconds }) => seconds === first)
    ? [`Ролик идёт ${clock(first, round)}.`]
    : lengths.map(({ app, seconds }) => `${app}: ${clock(seconds, round)}.`)
  if (over.length > 0) {
    const excess = Math.max(...over.map(({ app, seconds }) => seconds - UPLOAD_LIMIT_SECONDS[app]))
    said.push(...over.map(({ app }) => LIMIT_SENTENCE[app]), `Уберите из монтажа ${clock(excess, Math.ceil)}.`)
  }
  return said.join(" ")
}

export const checkTitle = (check: ReelCheck): string => {
  switch (check.id) {
    case "texts": return `Надписи в полях ${appList(check.apps)}`
    case "places": return "Вопросы в монтаже"
    case "length": return `Длина для ${appList(lengthsOf(check).map(({ app }) => app))}`
    case "loudness": return "Громкость"
  }
}

export const checkSentence = (check: ReelCheck): string => {
  switch (check.id) {
    case "texts":
      if (check.state === "outside") return `Надпись «${check.text}» выходит за поля ${check.app}. Сократите её на шаге «Монтаж».`
      return check.state === "inside" ? "Все надписи внутри полей." : "Студия не смогла проверить надписи. Подробности в журнале студии. Откройте шаг заново."
    case "places":
      return check.open === 0 ? "Вопросов не осталось." : `В монтаже остались вопросы: ${check.open}. Ответьте на них на шаге «Монтаж».`
    case "length":
      return lengthSentence(check)
    case "loudness":
      return `Студия выравнивает громкость при сборке, но не нашла у ${appList(check.apps)} опубликованных требований к громкости загружаемого ролика. Поэтому громкость не закрывает скачивание.`
  }
}

export const placeOf = (check: ReelCheck): string | undefined => "part" in check ? check.part : undefined
