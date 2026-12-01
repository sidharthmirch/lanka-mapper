// Runs the catalogue-wide checks (src/**/*.catalog.test.ts) against the committed snapshots.
import { spawnSync } from 'node:child_process'

const result = spawnSync('npx', ['vitest', 'run'], { stdio: 'inherit', shell: true, env: { ...process.env, CATALOG: '1' } })
process.exit(result.status ?? 1)
