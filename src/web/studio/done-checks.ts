import { SILENCE_LUFS } from "../../shared/reel.ts"
import { stepPath } from "../../shared/page.ts"
import { checkList, checkSentence, checkTitle, markOf, placeOf, type Checks, type Mark, type ReelCheck } from "../../shared/reel-checks.ts"
import { h } from "../dom.ts"
import { lufs } from "../sound-verdict.ts"
import { icon } from "./icons.ts"

const MARK_LABEL = { pass: "Пройдена", fail: "Не пройдена", note: "Без проверки" } satisfies Record<Mark, string>

const fixPath = (projectId: string, check: ReelCheck): string => {
  const part = placeOf(check)
  const montage = stepPath(projectId, "montage")
  return part === undefined ? montage : `${montage}?part=${encodeURIComponent(part)}`
}

const hasPlace = (check: ReelCheck): boolean => !(check.id === "texts" && check.state === "unmeasured")

const markNode = (mark: Mark): HTMLElement => {
  const node = h("span", { class: `done-check__mark done-check__mark--${mark}`, role: "img", "aria-label": MARK_LABEL[mark] })
  if (mark === "pass") node.append(icon("check"))
  if (mark === "fail") node.append(icon("close"))
  return node
}

const reading = (measuredLufs: number): string =>
  measuredLufs <= SILENCE_LUFS ? "Громкость ниже порога измерения." : `После выравнивания: ${lufs(measuredLufs)}.`

const row = (projectId: string, check: ReelCheck, measuredLufs: number | undefined): HTMLElement => {
  const mark = markOf(check)
  const sentence = check.id === "loudness" && measuredLufs !== undefined
    ? `${reading(measuredLufs)} ${checkSentence(check)}`
    : checkSentence(check)
  const fix = mark === "fail" && hasPlace(check)
    ? h("a", { class: "btn btn--quiet btn--start done-check__fix", href: fixPath(projectId, check) }, "Исправить", icon("right"))
    : undefined
  return h("li", { class: `done-check done-check--${mark}`, "data-check": check.id },
    markNode(mark),
    h("div", { class: "done-check__text" },
      h("p", { class: "done-check__title" }, checkTitle(check)),
      h("p", { class: "hint" }, sentence)),
    ...fix === undefined ? [] : [fix])
}

interface Painted<Input> {
  readonly node: HTMLElement
  readonly paint: (checks: Input, measuredLufs?: number) => void
}

export const checkRows = (projectId: string): Painted<ReadonlyArray<ReelCheck>> => {
  const node = h("ul", { class: "done-checks__list", hidden: true })
  let painted = ""
  return {
    node,
    paint: (checks, measuredLufs) => {
      node.hidden = checks.length === 0
      const key = JSON.stringify([checks, measuredLufs])
      if (key === painted) return
      painted = key
      node.replaceChildren(...checks.map((check) => row(projectId, check, measuredLufs)))
    }
  }
}

export const checkListView = (projectId: string): Painted<Checks> => {
  const rows = checkRows(projectId)
  const node = h("section", { class: "done-checks", "aria-labelledby": "done-checks-title" },
    h("h2", { id: "done-checks-title" }, "Проверка перед скачиванием"), rows.node)
  return { node, paint: (checks, measuredLufs) => { rows.paint(checkList(checks), measuredLufs) } }
}
