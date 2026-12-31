import { expect, test } from "@playwright/test"
import { readFile } from "node:fs/promises"

test.beforeEach(async ({ page }) => {
  // Exercise the title fallback without relying on third-party cover servers.
  await page.route("https://**", route => route.abort())
})

for (const [width, height, demo] of [[360, 640, "anime"], [844, 390, "manga"]] as const) {
  test.describe(`${demo} on a ${width}×${height} phone`, () => {
    test.use({ viewport: { width, height }, screen: { width, height }, isMobile: true, hasTouch: true })

    test("navigate the cards and download a summary", async ({ page }) => {
      const errors: string[] = []
      page.on("pageerror", error => errors.push(error.message))
      await page.goto("/?demo=" + demo)
      const current = page.locator("main > section.story:last-child")
      await expect(current).toHaveClass(/opening/)
      for (let n = 0; n < 40; n++) {
        await expect(page.locator("main > section")).toHaveCount(1)
        const next = current.getByRole("button", { name: "Next", exact: true })
        await expect(next).toBeInViewport({ ratio: 0.95 })
        const body = current.locator(":scope > .body")
        expect(await body.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
        if (await next.isDisabled()) break
        const previous = await current.elementHandle()
        await next.click()
        await previous.waitForElementState("hidden")
      }
      await expect(current).toHaveClass(/share/)
      const download = page.waitForEvent("download")
      await current.getByRole("button", { name: "Save image" }).click()
      const png = await readFile(await (await download).path())
      expect(png.toString("ascii", 1, 4)).toBe("PNG")
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350])
      expect(errors).toEqual([])
      if (demo === "anime") {
        // A device with native file sharing should receive the same PNG.
        await page.evaluate(() => {
          Object.defineProperties(navigator, {
            canShare: { value: () => true },
            share: { value: async ({ files }: ShareData) => {
              document.body.dataset.shared = files?.[0]?.type
            } },
          })
        })
        await current.getByRole("button", { name: "Save image" }).click()
        await expect(page.locator("body")).toHaveAttribute("data-shared", "image/png")
      }
    })
  })
}

test("an older export stays offline through the recap", async ({ page }) => {
  const requests: string[] = []
  page.on("request", r => { if (r.url().startsWith("https:")) requests.push(r.url()) })
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto("/")
  await page.getByText("MyAnimeList", { exact: true }).click()
  await page.context().setOffline(true)
  await page.locator(".yearField").click()
  await page.getByRole("option", { name: "2008" }).click()
  const xml = `<?xml version="1.0"?><myanimelist><myinfo><user_name>Mika</user_name></myinfo>
    <anime><series_animedb_id>1</series_animedb_id><series_title>Example</series_title>
    <my_watched_episodes>12</my_watched_episodes><my_status>Completed</my_status>
    <my_start_date>2008-01-01</my_start_date><my_finish_date>2008-03-01</my_finish_date></anime></myanimelist>`
  await page.locator('input[type="file"]').setInputFiles({ name: "list.xml", mimeType: "text/xml", buffer: Buffer.from(xml) })
  await page.getByRole("button", { name: "Make my recap" }).click()
  await expect(page.locator("main .opening")).toContainText("2008")
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect(page.locator("main .damage")).toBeVisible()
  expect(requests).toEqual([])
})

test("both export sources allow older years and switching to AniList resets them", async ({ page }) => {
  await page.goto("/")
  for (const [source, first] of [["MyAnimeList", 2004], ["AniDB", 2002]] as const) {
    await page.getByText(source, { exact: true }).click()
    await page.locator(".yearField").click()
    await expect(page.getByRole("option").last()).toHaveText(String(first))
    await page.getByRole("option", { name: String(first) }).click()
    await expect(page.locator(".yearField")).toContainText(String(first))
    await page.getByText("AniList", { exact: true }).click()
    await page.locator(".yearField").click()
    await expect(page.getByRole("option").last()).toHaveText("2013")
    await expect(page.getByRole("option", { selected: true })).toHaveCount(1)
    await page.keyboard.press("Escape")
  }
})

test("switching sources keeps the header and tabs anchored and both exports aligned", async ({ page }) => {
  await page.goto("/")
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [[1440, 900], [960, 620], [900, 1000], [1024, 768], [320, 740], [390, 844], [360, 640], [320, 568], [640, 360]]) {
    await page.setViewportSize({ width, height })
    const positions = async () => page.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
      return {
        anchors: [".logo", ".shapes", ".lead", ".source"].map(selector => rect(selector).top),
        fields: rect(".fields").top,
        submit: rect("form button.btn").top,
        bottom: rect(".start p.small").bottom,
      }
    })
    const initial = await positions()
    let exportLayout: typeof initial | undefined
    for (const source of ["MyAnimeList", "AniDB", "AniList"]) {
      await page.getByText(source, { exact: true }).click()
      await page.evaluate(() => document.fonts.ready)
      const current = await positions()
      expect(current.anchors, `${width}×${height} ${source}`).toEqual(initial.anchors)
      if (source === "MyAnimeList") {
        expect(current.fields).toBeGreaterThan(initial.fields)
        exportLayout = current
      } else if (source === "AniDB") expect(current).toEqual(exportLayout)
      else expect(current).toEqual(initial)
    }
  }
})

test("clicking outside the year picker cancels without changing the year", async ({ page }) => {
  await page.goto("/")
  const field = page.locator(".yearField")
  const picker = page.getByRole("dialog", { name: "Pick a year" })
  const original = await field.innerText()
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await field.click()
    await picker.getByRole("heading").click()
    await expect(picker).toBeVisible()
    await page.mouse.click(5, 5)
    await expect(picker).toBeHidden()
    await expect(field).toBeFocused()
    await expect(field).toHaveText(original, { useInnerText: true })
  }
})
