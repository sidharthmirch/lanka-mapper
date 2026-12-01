import { test, expect, type Page } from '@playwright/test'
import { openTimeMapDataset, waitForDataset } from './helpers'

/** How much of `selector`'s box lies under a floating panel or outside the map, and whether a panel is drawn over it. */
async function hiddenUnderPanels(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const card = document.querySelector(sel)!.getBoundingClientRect()
    const map = document.querySelector('.leaflet-container')!.getBoundingClientRect()
    const panels = Array.from(document.querySelectorAll('#main-content [data-map-overlay-role]'))
      .filter((el) => !el.parentElement?.closest('[data-map-overlay-role]'))
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
    const overlap = (a: DOMRect, b: DOMRect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
      * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
    const corners = [[6, 6], [card.width - 6, 6], [6, card.height - 6], [card.width - 6, card.height - 6]]
    const coveredCorner = corners.some(([x, y]) => {
      const top = document.elementFromPoint(card.left + x, card.top + y)
      return Boolean(top && !top.closest(sel) && top.closest('[data-map-overlay-role]'))
    })
    return {
      hidden: Math.round(panels.reduce((sum, p) => sum + overlap(card, p), 0) + card.width * card.height - overlap(card, map)),
      coveredCorner,
    }
  }, selector)
}

const mapPaneOffset = (page: Page) => page.locator('.leaflet-map-pane').evaluate((el) => (el as HTMLElement).style.transform)

test('a plant popup opens clear of Top Regions, the legend and the layers panel, without moving the map', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openTimeMapDataset(page)
  await page.locator('[data-map-overlay-role="layers-button"]').click()
  await page.getByRole('checkbox', { name: 'Power plants' }).check()
  await expect(page.locator('.leaflet-plants-pane path.leaflet-interactive').first()).toBeAttached()

  // The plants nearest each panel's inner edge: the cases where a centred popup would slide under it.
  const targets = await page.evaluate(() => {
    const panels = ['rankings', 'legend', 'layers-panel']
      .map((role) => document.querySelector(`[data-map-overlay-role="${role}"]`)?.getBoundingClientRect())
      .filter((r): r is DOMRect => Boolean(r))
    const plants = Array.from(document.querySelectorAll('.leaflet-plants-pane path.leaflet-interactive'))
      .map((el, index) => {
        const r = el.getBoundingClientRect()
        return { index, x: r.left + r.width / 2, y: r.top + r.height / 2 }
      })
      .filter((p) => !panels.some((r) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom))
    return panels.map((panel) => {
      const distance = (p: { x: number; y: number }) => Math.min(Math.abs(p.x - panel.left), Math.abs(p.x - panel.right))
      return plants.sort((a, b) => distance(a) - distance(b))[0]?.index
    }).filter((i): i is number => i !== undefined)
  })
  expect(targets.length).toBeGreaterThan(0)

  const before = await mapPaneOffset(page)
  for (const index of targets) {
    await page.locator('.leaflet-plants-pane path.leaflet-interactive').nth(index).dispatchEvent('click')
    await expect(page.getByTestId('plant-popup')).toBeVisible()
    const placed = await hiddenUnderPanels(page, '.leaflet-popup-content-wrapper')
    expect(placed.coveredCorner).toBe(false)
    expect(placed.hidden).toBe(0)
    await page.locator('.leaflet-popup-close-button').click()
  }
  expect(await mapPaneOffset(page)).toBe(before)
})

test('the legend explains empty fixed classes and shows a withheld note only in its own year', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  for (const [year, empty, withheld] of [[2011, true, false], [2006, true, true]] as const) {
    await page.goto(`/?dataset=province-gdp-by-sector&year=${year}`)
    await waitForDataset(page)
    const legend = page.locator('[data-map-overlay-role="legend"]')
    await expect(legend).toContainText('Scale')
    await expect(legend.getByTestId('legend-empty-classes')).toHaveCount(empty ? 1 : 0)
    await expect(legend.getByText('Classes are fixed across 2006–2011, so some are empty this year.')).toHaveCount(empty ? 1 : 0)
    await expect(legend.getByText(/2006 is withheld/)).toHaveCount(withheld ? 1 : 0)
  }
})

test('focusing a Top Regions row lifts that region on the map and shows its value there', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openTimeMapDataset(page)
  const row = page.getByTestId('ranking-row').nth(2)
  const name = (await row.locator('span.truncate').textContent())?.trim() ?? ''
  await row.focus()
  const tooltip = page.getByTestId('map-tooltip')
  await expect(tooltip).toContainText(name)
  await expect(tooltip).toContainText('2012')
  await expect(page.locator('.leaflet-region-lift-pane')).toHaveAttribute('data-lifted', '')
  await row.blur()
  await expect(tooltip).toHaveCount(0)
})

test('the time card steps with step icons, restarts from the first year, and does not restate the scrubber', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openTimeMapDataset(page)
  const card = page.getByTestId('map-time-toolbar')
  await expect(card).not.toContainText(/Year \d+ of \d+/)
  await expect(card.getByRole('button', { name: 'Previous year' }).locator('[data-testid="ChevronLeftIcon"]')).toHaveCount(1)
  await expect(card.getByRole('button', { name: 'Next year' }).locator('[data-testid="ChevronRightIcon"]')).toHaveCount(1)

  // Play on the last year starts again from the first.
  await card.getByTestId('time-card-year').click()
  await page.getByRole('menuitem', { name: '2024' }).click()
  await expect(card.getByTestId('time-card-year')).toHaveText('2024')
  await card.getByRole('button', { name: 'Play map time animation' }).click()
  await expect(card.getByTestId('time-card-year')).toHaveText(/^18\d\d$/, { timeout: 3000 })
  await card.getByRole('button', { name: 'Pause map time animation' }).click()
})

test('floating panels put their move and close buttons in the heading row', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openTimeMapDataset(page)
  await page.locator('[data-map-overlay-role="layers-button"]').click()
  for (const [role, label, heading] of [['rankings', 'Top Regions', 'Top Regions'], ['layers-panel', 'Map layers', 'Map layers']] as const) {
    const panel = page.locator(`[data-map-overlay-role="${role}"]`)
    // The card is the panel's only child: no toolbar strip above it.
    await expect(panel.locator(':scope > *')).toHaveCount(1)
    const close = panel.getByRole('button', { name: `Close ${label}` })
    const move = panel.getByRole('button', { name: `Move ${label}` })
    const title = panel.getByText(heading, { exact: true }).first()
    const [closeBox, moveBox, titleBox] = await Promise.all([close.boundingBox(), move.boundingBox(), title.boundingBox()])
    // Same row as the heading.
    expect(Math.abs((closeBox!.y + closeBox!.height / 2) - (titleBox!.y + titleBox!.height / 2))).toBeLessThan(16)
    expect(Math.abs((moveBox!.y + moveBox!.height / 2) - (titleBox!.y + titleBox!.height / 2))).toBeLessThan(16)
  }
})
