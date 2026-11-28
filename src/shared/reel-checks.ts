import { Schema } from "effect"
import { App } from "./brief.ts"

// The longest finished file each app takes when a person uploads it, in seconds, inclusive.
const LONGEST = { Instagram: 20 * 60, TikTok: 60 * 60, "YouTube Shorts": 3 * 60 } as const satisfies Record<App, number>
const INSTAGRAM_RECOMMENDS_UP_TO = 3 * 60

const Part = Schema.optionalKey(Schema.String)
const CheckedApps = Schema.NonEmptyArray(App)

export const TextsCheck = Schema.Union([
  Schema.Struct({ id: Schema.Literal("texts"), state: Schema.Literals(["inside", "unmeasured"]), apps: CheckedApps }),
  Schema.Struct({ id: Schema.Literal("texts"), state: Schema.Literal("outside"), apps: CheckedApps, app: App, text: Schema.String, part: Part })
])
export type TextsCheck = typeof TextsCheck.Type

export const PlacesCheck = Schema.Struct({ id: Schema.Literal("places"), open: Schema.Int, part: Part })
export type PlacesCheck = typeof PlacesCheck.Type

const LengthCheck = Schema.Struct({ id: Schema.Literal("length"), seconds: Schema.Finite, apps: CheckedApps })
type LengthCheck = typeof LengthCheck.Type

const LoudnessCheck = Schema.Struct({ id: Schema.Literal("loudness"), apps: CheckedApps })

export const ReelChecks = Schema.Struct({ texts: TextsCheck, places: PlacesCheck, length: LengthCheck, loudness: LoudnessCheck })
export type ReelChecks = typeof ReelChecks.Type

export const DOWNLOAD_CLOSED = "Скачать ролик можно, когда пройдены все проверки выше."

export type ReelCheck = ReelChecks[keyof ReelChecks]

export type Mark = "pass" | "fail" | "note"

const tooLongFor = (check: LengthCheck): ReadonlyArray<App> => check.apps.filter((app) => check.seconds > LONGEST[app])

export const markOf = (check: ReelCheck): Mark => {
  switch (check.id) {
    case "texts": return check.state === "inside" ? "pass" : "fail"
    case "places": return check.open === 0 ? "pass" : "fail"
    case "length": return tooLongFor(check).length === 0 ? "pass" : "fail"
    case "loudness": return "note"
  }
}

export const checkList = (checks: ReelChecks): ReadonlyArray<ReelCheck> => [checks.texts, checks.places, checks.length, checks.loudness]

export const buildFailures = (checks: ReelChecks): ReadonlyArray<ReelCheck> => checkList(checks).filter((check) => markOf(check) === "fail")

export const blocksBuild = (checks: ReelChecks): boolean => buildFailures(checks).length > 0

export const opensDownload = (checks: ReelChecks | undefined): boolean => checks !== undefined && !blocksBuild(checks)

const clock = (seconds: number, round: (value: number) => number = Math.round): string => {
  const whole = round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`
}

const appList = (apps: ReadonlyArray<App>): string =>
  apps.length < 2 ? apps.join("") : `${apps.slice(0, -1).join(", ")} и ${apps.at(-1)}`

const LIMIT_SENTENCE = {
  Instagram: `Instagram берёт ролики до ${clock(LONGEST.Instagram)}.`,
  TikTok: `TikTok берёт ролики до ${clock(LONGEST.TikTok)}.`,
  "YouTube Shorts": `YouTube Shorts берёт ролики до ${clock(LONGEST["YouTube Shorts"])}, а более длинный ролик YouTube выложит обычным видео.`
} as const satisfies Record<App, string>

const lengthSentence = (check: LengthCheck): string => {
  const over = tooLongFor(check)
  const unrecommended = check.apps.includes("Instagram") && !over.includes("Instagram") && check.seconds > INSTAGRAM_RECOMMENDS_UP_TO
  const said = [`Ролик идёт ${clock(check.seconds, over.length > 0 || unrecommended ? Math.ceil : Math.round)}.`]
  if (unrecommended) said.push(`Instagram не рекомендует новым зрителям ролики длиннее ${clock(INSTAGRAM_RECOMMENDS_UP_TO)}.`)
  if (over.length > 0) {
    const limit = Math.min(...over.map((app) => LONGEST[app]))
    said.push(...over.map((app) => LIMIT_SENTENCE[app]), `Уберите из монтажа ${clock(check.seconds - limit, Math.ceil)}.`)
  }
  return said.join(" ")
}

export const checkTitle = (check: ReelCheck): string => {
  switch (check.id) {
    case "texts": return `Надписи в полях ${appList(check.apps)}`
    case "places": return "Вопросы в монтаже"
    case "length": return `Длина для ${appList(check.apps)}`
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
