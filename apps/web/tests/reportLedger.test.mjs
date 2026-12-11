import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { transformWithOxc } from 'vite'

const source = await readFile(new URL('../src/lib/reportLedger.ts', import.meta.url), 'utf8')
const js = (await transformWithOxc(source, 'reportLedger.ts')).code
const { loadReportLedger, ledgerDate } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

const entry = id => ({ id, kind: 'deposit', amount_cents: 100, note_enc: null, created_at: '2026-01-01T00:00:00' })

test('loads every page using API-sized requests and encoded cursors', async () => {
  const calls = []
  const items = await loadReportLedger(async path => {
    calls.push(path)
    if (calls.length === 1) return { items: [entry('a')], next_cursor: '2026-01-01T00:00:00|a' }
    return { items: [entry('b')], next_cursor: null }
  })
  assert.deepEqual(items.map(item => item.id), ['a', 'b'])
  assert.equal(new URLSearchParams(calls[0].split('?')[1]).get('limit'), '200')
  assert.equal(new URLSearchParams(calls[1].split('?')[1]).get('cursor'), '2026-01-01T00:00:00|a')
})

test('rejects repeated, incompatible and failed pages instead of returning partial data', async () => {
  await assert.rejects(loadReportLedger(async () => ({ items: [entry('a')], next_cursor: 'old-timestamp' })))
  await assert.rejects(loadReportLedger(async () => ({ items: [entry('a')], next_cursor: 'time|a' })), /duplicate/)
  let calls = 0
  await assert.rejects(loadReportLedger(async () => {
    if (++calls === 1) return { items: [entry('a')], next_cursor: 'time|a' }
    throw new Error('offline')
  }), /offline/)
})

test('interprets naive ledger timestamps as UTC', () => {
  assert.equal(ledgerDate('2026-01-01T00:00:00').toISOString(), '2026-01-01T00:00:00.000Z')
  assert.equal(ledgerDate('2026-01-01T03:00:00+03:00').toISOString(), '2026-01-01T00:00:00.000Z')
  assert.throws(() => ledgerDate('invalid'))
})
