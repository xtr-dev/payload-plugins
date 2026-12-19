// Run with `npm test`. Checks which changed paths keep a plugin's docs on its release tag.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isNonCode, latestVersionTag } from './sync.mjs'

test('docs, tests and tooling outside src/ are not code', () => {
  for (const path of [
    'README.md', 'docs/payments.md', '.github/workflows/ci.yml', 'LICENSE', '.gitignore',
    'upgrade-test/package.json', 'packages/x/tests/a.ts', 'test/run.ts', 'dev/payload.config.ts',
    'e2e/__tests__/a.ts', 'e2e/cart.test.ts', 'e2e/cart.spec.ts', 'vitest.config.ts',
    'vitest.e2e.config.mts', 'playwright.config.ts', 'knip.json', 'knip.config.ts',
    'CONTRIBUTING.md', 'CLAUDE.md', '.claude/settings.json',
  ]) assert.ok(isNonCode(path), path)
})

test('package files, the lockfile and src/ are code', () => {
  for (const path of [
    'package.json', 'pnpm-lock.yaml', 'tsconfig.json', 'src/index.ts', 'src/cart.test.ts',
    'src/__tests__/a.ts', 'src/dev/seed.ts', 'src/knip.ts',
  ]) assert.ok(!isNonCode(path), path)
})

test('the latest version tag is picked by version, not by name', () => {
  assert.equal(latestVersionTag(['v0.9.0', 'v0.10.7', 'v0.10.10', 'v0.2.0']), 'v0.10.10')
  assert.equal(latestVersionTag(['v1.0.0-rc.1', 'v0.10.7', 'latest']), 'v0.10.7')
  assert.equal(latestVersionTag(['nightly']), null)
  assert.equal(latestVersionTag([]), null)
})
