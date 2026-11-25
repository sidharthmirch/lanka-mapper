import { expect, type Page } from '@playwright/test'

/** A curated, same-origin dataset that is geographic and has a time series. */
export const CENSUS = 'population-by-district-census'

/** Wait until the active dataset has finished loading onto the canvas. */
export async function waitForDataset(page: Page) {
  await expect(page.getByTestId('active-dataset-title')).not.toBeEmpty({ timeout: 30000 })
  await expect(page.getByTestId('dataset-loading-overlay')).toHaveCount(0, { timeout: 30000 })
}

/** Fresh session (no persisted state) on the census map, via a deep link. */
export async function openTimeMapDataset(page: Page, query = '') {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.goto(`/?dataset=${CENSUS}&year=2012${query}`)
  await page.waitForSelector('.leaflet-container', { timeout: 30000 })
  await waitForDataset(page)
  await expect(page.getByRole('button', { name: 'Play map time animation' })).toBeVisible({ timeout: 30000 })
}
