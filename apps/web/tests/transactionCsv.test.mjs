import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { transformWithOxc } from 'vite'

const source = await readFile(new URL('../src/lib/transactionCsv.ts', import.meta.url), 'utf8')
const { code: js } = await transformWithOxc(source, 'transactionCsv.ts')
const { transactionCsv } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

test('exports quoted, spreadsheet-safe text and currency-scaled amounts', () => {
  const csv = transactionCsv([{
    createdAt: '2026-12-10T09:00:00',
    kind: 'spend',
    from: '=unsafe',
    to: 'food, "tea"\nmore',
    amountMinor: 23025,
  }], 'KES', 2)

  assert.equal(csv, '\uFEFF"Date (UTC)","Type","From","To","Amount","Currency"\r\n' +
    '"2026-12-10T09:00:00","spend","\'=unsafe","food, ""tea""\nmore",230.25,"KES"\r\n')
})

test('supports zero- and three-decimal currencies without losing minor units', () => {
  const row = { createdAt: '', kind: '', from: '', to: ' +formula', amountMinor: 5 }
  assert.match(transactionCsv([row], 'JPY', 0), /"' \+formula",5,"JPY"/)
  assert.match(transactionCsv([row], 'KWD', 3), /"' \+formula",0\.005,"KWD"/)
  assert.throws(() => transactionCsv([{ ...row, amountMinor: Number.MAX_SAFE_INTEGER + 1 }], 'KES', 2))
})
