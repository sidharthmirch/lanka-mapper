import { test, expect } from '@playwright/test'
import { CENSUS, openTimeMapDataset, waitForDataset } from './helpers'

test('catalog loads and reports its size', async ({ page }) => {
  await page.goto('/')
  const status = page.getByRole('button', { name: /Catalog status/ })
  await expect
    .poll(async () => Number(((await status.getAttribute('aria-label')) ?? '').replace(/,/g, '').match(/(\d+) datasets/)?.[1] ?? 0), { timeout: 30000 })
    .toBeGreaterThan(0)
})

test('global search finds datasets', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('combobox', { name: 'Search all datasets' }).fill('district')
  await expect.poll(() => page.getByRole('option').count(), { timeout: 20000 }).toBeGreaterThanOrEqual(3)
})

test('map renders the choropleth', async ({ page }) => {
  await openTimeMapDataset(page)
  await expect(page.locator('.leaflet-container canvas').first()).toBeVisible()
})

test('light is the default theme and the toggle flips it', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  const html = page.locator('html')
  await page.getByRole('button', { name: 'Switch to dark theme' }).click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'Switch to light theme' }).click()
  await expect(html).toHaveAttribute('data-theme', 'light')
})

test('table tab ranks regions for the shared year', async ({ page }) => {
  await openTimeMapDataset(page)
  await page.getByRole('tab', { name: 'Table' }).click()
  const table = page.getByTestId('region-table')
  await expect(table.locator('tbody tr')).toHaveCount(25)
  await expect(table.locator('tbody tr').first()).toContainText('Colombo')
  // Grouped full precision, never compact or ungrouped, in the table (#, District, Province, the ranked rate, the published value).
  await expect(table.locator('tbody tr').first().locator('td').nth(4)).toHaveText(/^\d{1,3}(?:,\d{3}){2}$/)
  // Sorting by Province groups the districts under one subtotal row per province.
  await table.getByRole('button', { name: 'Province' }).click()
  await expect(table.getByTestId('table-province-group')).toHaveCount(9)
})

test('hovering a region shows its readout and leaving hides it', async ({ page }) => {
  await openTimeMapDataset(page)
  const map = page.locator('.leaflet-container')
  const box = await map.boundingBox()
  const insets = ((await map.getAttribute('data-map-insets')) ?? '20 20 20 20').split(' ').map(Number)
  const frameX = Number((await map.getAttribute('data-map-frame-x')) ?? '0.5')
  expect(box).toBeTruthy()
  // The fitted island's centre (inland Sri Lanka) sits at the frame centre.
  const x = box!.x + box!.width * frameX
  const y = box!.y + (insets[0] + (box!.height - insets[2])) / 2
  await page.mouse.move(x, y)
  const tooltip = page.getByTestId('map-tooltip')
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText(/persons|No data/)
  await page.mouse.move(box!.x + 4, box!.y + box!.height - 4)
  await page.mouse.move(2, 2)
  await expect(tooltip).toHaveCount(0)
})

test('a deep link restores dataset, year, region and tab, and Back walks the selection', async ({ page }) => {
  await page.goto(`/?dataset=${CENSUS}&year=2001&region=Kandy&tab=table`)
  await waitForDataset(page)
  await expect(page.getByTestId('active-dataset-title')).toHaveText('Population by District (Census)')
  await expect(page.getByTestId('context-year')).toHaveText('2001')
  const table = page.getByTestId('region-table')
  await expect(table.locator('tr[aria-selected="true"]')).toContainText('Kandy')

  await table.locator('tbody tr').filter({ hasText: 'Colombo' }).click()
  await expect(page).toHaveURL(/region=Colombo/)
  await expect(page.getByTestId('context-region')).toContainText('Colombo')

  await page.goBack()
  await expect(page).toHaveURL(/region=Kandy/)
  await expect(table.locator('tr[aria-selected="true"]')).toContainText('Kandy')
})

test('the bar under the rail lists the selection and every pin, and Clear all empties both', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/?dataset=${CENSUS}&region=Kandy&pins=Galle,Matara`)
  await waitForDataset(page)
  await expect(page.getByTestId('context-region')).toContainText('Kandy')
  await expect(page.getByTestId('context-pins').locator('li')).toHaveText(['Galle', 'Matara'])

  await page.getByTestId('context-pins').getByRole('button', { name: 'Unpin Galle' }).click()
  await expect(page.getByTestId('context-pins').locator('li')).toHaveText(['Matara'])
  await page.getByTestId('context-clear-all').click()
  await expect(page.getByTestId('context-region')).toHaveCount(0)
  await expect(page.getByTestId('context-pins')).toHaveCount(0)
  await expect(page).not.toHaveURL(/region=|pins=/)
})

test('a region selected on the map is selected in the plot and the table', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openTimeMapDataset(page)
  await page.getByTestId('ranking-row').filter({ hasText: 'Gampaha' }).click()
  await expect(page.getByTestId('region-profile')).toContainText(/#\d+ of 25/)

  await page.getByRole('tab', { name: 'Plots' }).click()
  await expect(page.getByRole('button', { name: /^Gampaha/, pressed: true })).toBeVisible()

  await page.getByRole('tab', { name: 'Table' }).click()
  await expect(page.getByTestId('region-table').locator('tr[aria-selected="true"]')).toContainText('Gampaha')
})

test('a plot lens round-trips through the URL, and Auto drops it', async ({ page }) => {
  await page.goto(`/?dataset=${CENSUS}&tab=plots&lens=heatmap`)
  await waitForDataset(page)
  const lenses = page.getByTestId('lens-switch')
  await expect(lenses.getByRole('radio', { name: 'Grid' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('[data-lens="heatmap"]').getByTestId('plot-canvas')).toBeVisible()

  await lenses.getByRole('radio', { name: /^Auto:/ }).click()
  await expect(page).not.toHaveURL(/lens=/)
  await page.goBack()
  await expect(page).toHaveURL(/lens=heatmap/)
  await expect(lenses.getByRole('radio', { name: 'Grid' })).toHaveAttribute('aria-checked', 'true')
})
