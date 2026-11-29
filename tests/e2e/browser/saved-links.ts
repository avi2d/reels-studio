import assert from "node:assert/strict"
import type { ProductCheck } from "@avi2dg/checks/browser-hooks.ts"
import type { Page } from "playwright-core"
import { HOME_PATH, stepPath } from "../../../src/shared/page.ts"
import { address, timeout } from "./scenario.ts"

export interface SavedLinkFixtures {
  readonly createReel: (page: Page, title: string) => Promise<string>
  readonly deleteReel: (page: Page, title: string) => Promise<void>
}

export const savedLinks = (fixtures: SavedLinkFixtures): ProductCheck => ({
  name: "saved path and hash links open the matching studio screen without dropping search parameters or keeping the legacy fragment",
  run: async (page) => {
    page.setDefaultTimeout(timeout)
    const title = "Ролик по сохранённой ссылке"
    const id = await fixtures.createReel(page, title)
    const currentAddress = (): string => {
      const url = new URL(page.url())
      return url.pathname + url.search + url.hash
    }
    const opened = async (saved: string, heading: string | RegExp): Promise<string> => {
      await page.goto(address(saved))
      await page.getByRole("heading", { name: heading, exact: true, level: 1 }).waitFor()
      return currentAddress()
    }
    assert.equal(await opened("/new", "Ролики"), HOME_PATH)
    assert.equal(await opened("/videos", "Ролики"), HOME_PATH)
    assert.equal(await opened(`/new/${id}/plan`, "План"), stepPath(id, "plan"))
    assert.equal(await opened(`/new/${id}`, "Выберите записи"), stepPath(id, "records"))
    assert.equal(await opened(`/p/${id}`, "Выберите записи"), stepPath(id, "records"))
    const search = "?part=part-2&note=a%20b"
    assert.equal(await opened(`/new${search}`, "Ролики"), HOME_PATH + search)
    assert.equal(await opened(`/videos${search}`, "Ролики"), HOME_PATH + search)
    assert.equal(await opened(`/new/${id}/montage${search}`, /^Монтаж(?: \d+:\d{2})?$/u), stepPath(id, "montage") + search)
    assert.equal(await opened(`/new/${id}${search}`, "Выберите записи"), stepPath(id, "records") + search)
    assert.equal(await opened(`/p/${id}${search}`, "Выберите записи"), stepPath(id, "records") + search)
    assert.equal(await opened("/#/videos", "Ролики"), HOME_PATH)
    assert.equal(await opened(`/#/p/${id}`, "Выберите записи"), stepPath(id, "records"))
    assert.equal(await opened(`/${search}#/p/${id}`, "Выберите записи"), stepPath(id, "records") + search)
    await page.goto(address(HOME_PATH))
    await page.getByRole("heading", { name: "Ролики", exact: true, level: 1 }).waitFor()
    await page.evaluate((reel) => { location.hash = `#/p/${reel}` }, id)
    await page.getByRole("heading", { name: "Выберите записи", exact: true, level: 1 }).waitFor()
    assert.equal(currentAddress(), stepPath(id, "records"))
    await page.goto(address(HOME_PATH))
    await page.getByRole("heading", { name: "Ролики", exact: true, level: 1 }).waitFor()
    await page.evaluate(() => { location.hash = "#/videos" })
    await page.waitForURL(address(HOME_PATH))
    assert.equal(currentAddress(), HOME_PATH)
    await page.goto(address(stepPath(id, "records")))
    await page.getByRole("heading", { name: "Выберите записи", exact: true, level: 1 }).waitFor()
    await fixtures.deleteReel(page, title)
    return { targets: ["/new and /videos open the reel list", "/new/<reel>/plan opens step 2", "/new/<reel> and /p/<reel> open step 1", "legacy redirects and canonical rewrites preserve search parameters", "saved hash links clear the fragment on load and hashchange"], found: [] }
  }
})
