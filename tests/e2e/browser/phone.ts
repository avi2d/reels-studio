import assert from "node:assert/strict"
import type { ProductCheck } from "@avi2dg/checks/browser-hooks.ts"
import type { Locator, Page } from "playwright-core"
import { stepPath } from "../../../src/shared/page.ts"
import { address, timeout } from "./scenario.ts"

export interface PhoneFixtures {
  readonly uploadOnStudioPage: (page: Page) => Promise<ReadonlyArray<string>>
  readonly addChosen: (page: Page, title: string, names: ReadonlyArray<string>) => Promise<string>
  readonly approvePlan: (page: Page, id: string) => Promise<void>
  readonly removeUploads: (names: ReadonlyArray<string>) => Promise<void>
  readonly montageHeading: (page: Page) => Locator
}

const VIEWPORT = { width: 402, height: 714 }

interface Point {
  readonly x: number
  readonly y: number
}

const centreOf = async (control: Locator): Promise<Point> => {
  const box = await control.boundingBox()
  assert(box !== null, "The control must have bounds")
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

const isTopAt = (control: Locator, point: Point): Promise<boolean> =>
  control.evaluate((element, { x, y }) => {
    const top = document.elementFromPoint(x, y)
    return top !== null && element.contains(top)
  }, point)

export const montageUndoDoesNotCoverNext = (fixtures: PhoneFixtures): ProductCheck => ({
  name: "at 402 by 714 the removed-part notice and the next step are each the topmost thing at their own centre and tappable, so undo restores the part instead of covering navigation or losing the edit",
  run: async (page) => {
    const browser = page.context().browser()
    assert(browser !== null, "The browser checks must run in a browser that opens new contexts")
    const context = await browser.newContext({ viewport: VIEWPORT, hasTouch: true })
    const tab = await context.newPage()
    tab.setDefaultTimeout(timeout)
    const title = "Проверка отмены на телефоне"
    let takes: ReadonlyArray<string> = []
    let id: string | undefined
    try {
      takes = await fixtures.uploadOnStudioPage(tab)
      id = await fixtures.addChosen(tab, title, takes.slice(0, 1))
      await fixtures.approvePlan(tab, id)
      await tab.getByRole("link", { name: "Шаг 3: Монтаж", exact: true }).tap()
      await fixtures.montageHeading(tab).waitFor()
      const part = tab.getByRole("heading", { name: "Начало", exact: true, level: 2 })
      await part.waitFor()
      await tab.getByText("Часть 1 из 2", { exact: true }).waitFor()
      const notice = tab.getByRole("status").filter({ hasText: "Часть «Начало» убрана." })
      const undo = notice.getByRole("button", { name: "Отменить", exact: true })
      const next = tab.locator(".next").getByRole("link", { name: "Дальше: оформление", exact: true })
      const scrollNow = (): Promise<number> => tab.evaluate(() => scrollY)
      const removePartAndMeasure = async (): Promise<{ readonly undoAt: Point; readonly nextAt: Point }> => {
        await tab.locator(".detail__head").getByRole("button", { name: "Ещё", exact: true }).tap()
        await tab.getByRole("menuitem", { name: "Убрать часть", exact: true }).tap()
        await notice.waitFor()
        await tab.getByText("Часть 1 из 1", { exact: true }).waitFor()
        const scrolled = await scrollNow()
        const [undoAt, nextAt] = await Promise.all([centreOf(undo), centreOf(next)])
        assert.equal(await scrollNow(), scrolled, "Measuring must not scroll the page")
        assert(await isTopAt(undo, undoAt), `«Отменить» must be topmost at its centre ${JSON.stringify(undoAt)}`)
        assert(await isTopAt(next, nextAt), `The next-step link must be topmost at its centre ${JSON.stringify(nextAt)}`)
        return { undoAt, nextAt }
      }
      const first = await removePartAndMeasure()
      await tab.touchscreen.tap(first.undoAt.x, first.undoAt.y)
      await tab.getByText("Часть 2 из 2", { exact: true }).waitFor()
      await notice.waitFor({ state: "hidden" })
      await tab.getByRole("navigation", { name: "Части", exact: true }).getByRole("button", { name: "1", exact: true }).tap()
      await part.waitFor()
      await tab.getByText("Часть 1 из 2", { exact: true }).waitFor()
      const second = await removePartAndMeasure()
      await tab.touchscreen.tap(second.nextAt.x, second.nextAt.y)
      await tab.waitForURL(address(stepPath(id, "look")), { timeout })
      await tab.getByRole("heading", { name: "Оформление", exact: true, level: 1 }).waitFor()
    } finally {
      try {
        if (id !== undefined) {
          const removed = await tab.request.delete(address(`/api/projects/${id}`))
          assert(removed.ok(), `The studio refused to delete the phone-check reel: ${removed.status()}`)
        }
        await fixtures.removeUploads(takes)
      } finally {
        await context.close()
      }
    }
    return { targets: ["removal notice and next-step link are each topmost at their centres at 402 by 714", "touching undo restores the part", "touching the next step works while the notice is visible"], found: [] }
  }
})
