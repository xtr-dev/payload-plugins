import test from 'node:test'
import assert from 'node:assert/strict'
import { provenance, indexPage } from './site-data.mjs'

test('provenance distinguishes release, legacy release and main', () => {
  assert.equal(provenance({ tag: 'v1', ref: 'v1' }), 'docs from release v1')
  assert.equal(provenance({ tag: 'v1' }), 'docs from release v1')
  assert.equal(provenance({ tag: 'v1', ref: 'abcdef123456' }), 'docs from main @abcdef1')
})
test('index keeps anchors and identifiers, deduplicates terms and omits body', () => {
  const page = { title: 'Errors', file: 'errors.html', headings: [{ id: 'error-1', text: 'Error' }],
    terms: ['z()', 'Not found', 'z()'], html: 'large body' }
  assert.deepEqual(indexPage({ title: 'Billing', slug: 'billing' }, page), {
    plugin: 'Billing', title: 'Errors', url: 'billing/errors.html',
    headings: page.headings, terms: ['Not found', 'z()'],
  })
  assert.equal(indexPage({ title: 'A', slug: 'a' }, { ...page, title: null, label: 'Guide' }).title, 'Guide')
})
