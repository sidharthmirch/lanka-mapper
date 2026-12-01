import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Checks over the live catalogue snapshots (*.catalog.test.ts) change with upstream data, so they run
// as `npm run validate:catalog` (CATALOG=1), never in the unit suite that gates a deploy.
const catalogChecks = 'src/**/*.catalog.test.ts'
const onlyCatalog = process.env.CATALOG === '1'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: [onlyCatalog ? catalogChecks : 'src/**/*.test.ts'],
    exclude: onlyCatalog ? ['**/node_modules/**'] : ['**/node_modules/**', catalogChecks],
  },
})
