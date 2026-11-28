import { expect, test } from "bun:test"
import { coveredSpans, faceCoverOf, isCovered, sheetTimes } from "../../src/shared/face-cover.ts"
import type { App } from "../../src/shared/brief.ts"
import { blocksBuild, checkSentence, checkTitle, markOf, opensDownload, type ReelChecks } from "../../src/shared/reel-checks.ts"
import { PASSING } from "./reel-check-fixtures.ts"

const lengthFor = (seconds: number, ...apps: [App, ...Array<App>]): ReelChecks => ({ ...PASSING, length: { id: "length", seconds, apps } })

for (const [app, limit] of [["Instagram", 1200], ["TikTok", 3600], ["YouTube Shorts", 180]] as const) {
  test(`${app} takes a file of exactly its limit and blocks one a second longer, not a single limit for every app`, () => {
    expect(markOf(lengthFor(limit, app).length)).toBe("pass")
    expect(opensDownload(lengthFor(limit, app))).toBe(true)
    expect(markOf(lengthFor(limit + 1, app).length)).toBe("fail")
    expect(blocksBuild(lengthFor(limit + 1, app))).toBe(true)
    expect(opensDownload(lengthFor(limit + 1, app))).toBe(false)
  })
}

test("a 3:10 reel for Instagram and TikTok passes, not blocked by the Shorts limit of an app that was not chosen", () => {
  const checks = lengthFor(190, "Instagram", "TikTok")
  expect(blocksBuild(checks)).toBe(false)
  expect(checkTitle(checks.length)).toBe("Длина для Instagram и TikTok")
})

test("a 3:10 reel for Instagram and YouTube Shorts names Shorts as the app it is too long for, not Instagram", () => {
  const checks = lengthFor(190, "Instagram", "YouTube Shorts")
  expect(blocksBuild(checks)).toBe(true)
  expect(checkSentence(checks.length)).toBe(
    "Ролик идёт 3:10. Instagram не рекомендует новым зрителям ролики длиннее 3:00. YouTube Shorts берёт ролики до 3:00, а более длинный ролик YouTube выложит обычным видео. Уберите из монтажа 0:10."
  )
})

test("Instagram's three minute recommendation is a note on a reel up to 20:00, not a failed check", () => {
  const checks = lengthFor(181, "Instagram")
  expect(markOf(checks.length)).toBe("pass")
  expect(opensDownload(checks)).toBe(true)
  expect(checkSentence(checks.length)).toBe("Ролик идёт 3:01. Instagram не рекомендует новым зрителям ролики длиннее 3:00.")
  expect(checkSentence(lengthFor(180, "Instagram").length)).toBe("Ролик идёт 3:00.")
  expect(checkSentence(lengthFor(181, "TikTok").length)).toBe("Ролик идёт 3:01.")
})

test("the cut to remove rounds up, so removing it leaves the reel within the limit, not a second over", () => {
  expect(checkSentence(lengthFor(1200.4, "Instagram").length)).toBe("Ролик идёт 20:01. Instagram берёт ролики до 20:00. Уберите из монтажа 0:01.")
})

test("loudness names the chosen apps and neither blocks the build nor closes the download", () => {
  const checks = { ...PASSING, loudness: { id: "loudness", apps: ["TikTok", "YouTube Shorts"] } } satisfies ReelChecks
  expect(markOf(checks.loudness)).toBe("note")
  expect(blocksBuild(checks)).toBe(false)
  expect(opensDownload(checks)).toBe(true)
  expect(checkTitle(checks.loudness)).toBe("Громкость")
  expect(checkSentence(checks.loudness)).toBe(
    "Студия выравнивает громкость при сборке, но не нашла у TikTok и YouTube Shorts опубликованных требований к громкости загружаемого ролика. Поэтому громкость не закрывает скачивание."
  )
})

test("an open question in the montage blocks the build and names how many are left", () => {
  const open = { ...PASSING, places: { id: "places", open: 2, part: "b" } } satisfies ReelChecks
  expect(blocksBuild(open)).toBe(true)
  expect(checkSentence(open.places)).toBe("В монтаже остались вопросы: 2. Ответьте на них на шаге «Монтаж».")
})

const middle = { x: 0.28, y: 0.3, size: 0.15 }
const lowRight = { x: 0.48, y: 0.6, size: 0.15 }

test("a face low on the right is under the Instagram buttons and a face high in the middle is not", () => {
  const gaze = { step: 0.5, samples: [], heads: [middle, lowRight, lowRight, middle, null] }
  expect(coveredSpans(gaze, 2.5, "Instagram")).toEqual([{ from: 0.5, to: 1.5 }])
})

test("a face just above Instagram's button column is under TikTok's taller one, so a TikTok file is not judged by Instagram's buttons", () => {
  const raised = { x: 0.45, y: 0.38, size: 0.1 }
  const gaze = { step: 0.5, samples: [], heads: [raised, raised] }
  expect(coveredSpans(gaze, 1, "Instagram")).toEqual([])
  expect(coveredSpans(gaze, 1, "TikTok")).toEqual([{ from: 0, to: 1 }])
})

test("a measured reel with no head is no face, not a face the buttons leave clear", () => {
  expect(faceCoverOf({ step: 0.5, samples: [], heads: [null, null] }, 1, "Instagram")).toEqual({ state: "no-face" })
  expect(faceCoverOf({ step: 0.5, samples: [] }, 1, "TikTok")).toEqual({ state: "no-face" })
})

test("a seen face outside the buttons is measured clear, not no face", () => {
  expect(faceCoverOf({ step: 0.5, samples: [], heads: [middle, null] }, 1, "Instagram")).toEqual({ state: "seen", covered: [] })
  expect(faceCoverOf({ step: 0.5, samples: [], heads: [lowRight, lowRight] }, 1, "Instagram")).toEqual({ state: "seen", covered: [{ from: 0, to: 1 }] })
})

test("every covered stretch gets a frame on the sheet, not only the evenly spaced ones", () => {
  const covered = [{ from: 4.1, to: 4.6 }]
  const times = sheetTimes(12, covered)
  expect(times.some((time) => isCovered(covered, time))).toBe(true)
  expect(times.length).toBeLessThanOrEqual(9)
})
